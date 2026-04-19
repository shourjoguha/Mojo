/**
 * Audio capture — getUserMedia + AudioContext + PCM AudioWorklet + VAD Worker + Meyda.
 *
 * Pipeline:
 *   getUserMedia → AudioContext → PcmWorkletNode
 *     → pcm_48k → Meyda features → audioStore
 *     → pcm_16k → VAD worker → smoother → audioStore
 *     → 100ms buffer → WebCodecs Opus (or raw PCM16 fallback) → WS audio_frame
 *
 * Exported:
 *   startCapture(config, wsClient) → CaptureHandle
 *   stopCapture()
 */
import { log } from "@/debug/logger";
import { useAudioStore } from "@/audio/store";
import { createAnalyser } from "@/audio/features";
import type { AudioConfig } from "@/config/schema";
import type { WsClient } from "@/ws/client";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CaptureHandle {
  stop: () => void;
}

// Message types from pcm-worklet.
interface Pcm48kMessage {
  type: "pcm_48k";
  samples: Float32Array;
  ts: number;
}

interface Pcm16kMessage {
  type: "pcm_16k";
  samples: Float32Array;
  ts: number;
}

type WorkletMessage = Pcm48kMessage | Pcm16kMessage | { type: string };

// Message types from vad-worker.
interface VadMessage {
  type: "vad";
  prob: number;
  ts: number;
}

type VadWorkerMessage = VadMessage | { type: "vad_ready" } | { type: "vad_error"; message: string };

// ---------------------------------------------------------------------------
// Module-level singleton
// ---------------------------------------------------------------------------

let handle: CaptureHandle | null = null;

// ---------------------------------------------------------------------------
// Opus / PCM16 encoder state
// ---------------------------------------------------------------------------

const SAMPLES_PER_CHUNK_48K = 4800; // 100ms @ 48kHz

/**
 * Try to build an Opus-encoded buffer from accumulated PCM.
 * Returns a Uint8Array of encoded bytes, or null if unsupported.
 * Falls back to raw PCM16 (24kHz) on browsers without WebCodecs AudioEncoder.
 */
async function encodeOpus(
  pcmAccum: Float32Array,
  audioCfg: AudioConfig
): Promise<{ bytes: Uint8Array; encoding: "opus" | "pcm16" } | null> {
  if (pcmAccum.length < SAMPLES_PER_CHUNK_48K) return null;

  const frame = pcmAccum.slice(0, SAMPLES_PER_CHUNK_48K);

  // WebCodecs path — Chrome 94+.
  if (
    typeof AudioEncoder !== "undefined" &&
    typeof AudioData !== "undefined"
  ) {
    return new Promise<{ bytes: Uint8Array; encoding: "opus" | "pcm16" } | null>(
      (resolve) => {
        const chunks: EncodedAudioChunk[] = [];
        let resolved = false;

        const encoder = new AudioEncoder({
          output: (chunk) => {
            chunks.push(chunk);
          },
          error: (err) => {
            log.warn("audio.capture", "opus_encoder_error", {
              message: err.message,
            });
            if (!resolved) {
              resolved = true;
              // Fall through to PCM16 below.
              resolve(encodePcm16(frame, audioCfg));
            }
          },
        });

        encoder.configure({
          codec: "opus",
          sampleRate: audioCfg.capture.sample_rate,
          numberOfChannels: 1,
          bitrate: audioCfg.transport.opus_bitrate_kbps * 1000,
        });

        const audioData = new AudioData({
          format: "f32",
          sampleRate: audioCfg.capture.sample_rate,
          numberOfFrames: frame.length,
          numberOfChannels: 1,
          timestamp: performance.now() * 1000, // microseconds
          data: frame,
        });

        encoder.encode(audioData);
        audioData.close();

        void encoder.flush().then(() => {
          encoder.close();
          if (!resolved) {
            resolved = true;
            if (chunks.length === 0) {
              resolve(null);
              return;
            }
            // Concatenate all chunks.
            const totalBytes = chunks.reduce((sum, c) => sum + c.byteLength, 0);
            const buf = new Uint8Array(totalBytes);
            let offset = 0;
            for (const chunk of chunks) {
              const tmp = new Uint8Array(chunk.byteLength);
              chunk.copyTo(tmp);
              buf.set(tmp, offset);
              offset += chunk.byteLength;
            }
            resolve({ bytes: buf, encoding: "opus" });
          }
        });
      }
    );
  }

  // Fallback: raw PCM16 @ 24kHz (downsample from 48kHz by 2).
  return encodePcm16(frame, audioCfg);
}

/** Encode 48kHz float32 mono → 24kHz int16 raw bytes. */
function encodePcm16(
  frame: Float32Array,
  _audioCfg: AudioConfig
): { bytes: Uint8Array; encoding: "pcm16" } {
  // Downsample by 2: 48kHz → 24kHz.
  const out = new Int16Array(Math.floor(frame.length / 2));
  for (let i = 0; i < out.length; i++) {
    const s = (frame[i * 2] ?? 0 + (frame[i * 2 + 1] ?? 0)) * 0.5;
    // Clamp and convert to int16.
    out[i] = Math.max(-32768, Math.min(32767, Math.round(s * 32767)));
  }
  return { bytes: new Uint8Array(out.buffer), encoding: "pcm16" };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Start microphone capture and wire the full audio pipeline.
 * Safe to call multiple times — returns the existing handle if already running.
 */
export async function startCapture(
  audioCfg: AudioConfig,
  wsClient: WsClient
): Promise<CaptureHandle> {
  if (handle !== null) return handle;

  // 1. Mic permission.
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        sampleRate: audioCfg.capture.sample_rate,
        echoCancellation: audioCfg.capture.echo_cancellation,
        noiseSuppression: audioCfg.capture.noise_suppression,
        autoGainControl: audioCfg.capture.auto_gain_control,
        channelCount: 2, // stereo in; worklet averages to mono.
      },
    });
  } catch (err) {
    log.error("audio.capture", "permission_denied", err);
    throw err;
  }

  log.info("audio.capture", "mic_permission_granted");

  // 2. AudioContext @ 48kHz.
  const context = new AudioContext({
    sampleRate: audioCfg.capture.sample_rate,
    latencyHint: "interactive",
  });

  // 3. Load PCM worklet — Vite resolves the URL via ?worker&url or new URL().
  const workletUrl = new URL(
    "./worklets/pcm-worklet.ts",
    import.meta.url
  ).href;

  try {
    await context.audioWorklet.addModule(workletUrl);
  } catch (err) {
    log.error("audio.capture", "worklet_load_failed", err);
    throw err;
  }

  const workletNode = new AudioWorkletNode(context, "pcm-processor");

  // 4. Meyda analyser (48kHz, 1024-sample frames).
  const analyser = createAnalyser(
    audioCfg.features.fft_size,
    audioCfg.capture.sample_rate,
    audioCfg.features.mel_bands,
    audioCfg.features.onset.threshold
  );

  // 5. VAD worker.
  const vadWorker = new Worker(
    new URL("./workers/vad-worker.ts", import.meta.url),
    { type: "module" }
  );

  const modelUrl = "/models/silero_vad.onnx";
  vadWorker.postMessage({ type: "init", modelUrl });
  log.debug("audio.capture", "vad_worker_init", { modelUrl });

  // 6. VAD smoothing state.
  const threshold = audioCfg.vad.threshold;
  const hangoverMs = audioCfg.vad.hangover_ms;
  let lastSpeechTs = 0;

  vadWorker.onmessage = (ev: MessageEvent<VadWorkerMessage>): void => {
    const msg = ev.data;
    if (msg.type === "vad_ready") {
      log.info("audio.capture", "vad_worker_ready");
    } else if (msg.type === "vad_error") {
      log.warn("audio.capture", "vad_worker_error", { message: msg.message });
    } else if (msg.type === "vad") {
      const vadMsg = msg as VadMessage;
      const nowMs = Date.now();
      let isSpeech: boolean;
      if (vadMsg.prob > threshold) {
        lastSpeechTs = nowMs;
        isSpeech = true;
      } else {
        isSpeech = nowMs - lastSpeechTs < hangoverMs;
      }
      useAudioStore.getState().setFeatures({
        fftBands: useAudioStore.getState().fftBands,
        rms: useAudioStore.getState().rms,
        spectralCentroid: useAudioStore.getState().spectralCentroid,
        onsetAtMs: useAudioStore.getState().onsetAtMs,
        isSpeech,
      });
    }
  };

  // 7. Opus accumulation buffer.
  let pcmAccum = new Float32Array(0);
  let accumTsUnixMs = Date.now();

  // 8. Worklet message handler.
  workletNode.port.onmessage = (ev: MessageEvent<WorkletMessage>): void => {
    const msg = ev.data;

    if (msg.type === "pcm_48k") {
      const { samples, ts } = msg as Pcm48kMessage;

      // Meyda feature extraction.
      const features = analyser.extract(samples);
      const currentState = useAudioStore.getState();
      useAudioStore.getState().setFeatures({
        fftBands: features.fftBands,
        rms: features.rms,
        spectralCentroid: features.spectralCentroid,
        onsetAtMs: features.onset ? Date.now() : currentState.onsetAtMs,
        isSpeech: currentState.isSpeech,
      });

      // Accumulate for Opus encoding.
      const merged = new Float32Array(pcmAccum.length + samples.length);
      merged.set(pcmAccum);
      merged.set(samples, pcmAccum.length);
      pcmAccum = merged;

      // Flush every 100ms boundary.
      if (pcmAccum.length >= SAMPLES_PER_CHUNK_48K) {
        const isSpeechNow = useAudioStore.getState().isSpeech;
        const tsUnixMs = accumTsUnixMs;
        const chunk = pcmAccum.slice(0, SAMPLES_PER_CHUNK_48K);
        pcmAccum = pcmAccum.slice(SAMPLES_PER_CHUNK_48K);
        accumTsUnixMs = Date.now();

        if (!isSpeechNow) {
          encodeOpus(chunk, audioCfg)
            .then((encoded) => {
              if (encoded === null) return;
              wsClient.send({
                type: "audio_frame",
                payload: {
                  ts_unix_ms: tsUnixMs,
                  opus_bytes: encoded.bytes as Uint8Array<ArrayBuffer>,
                  is_speech: false,
                  encoding: encoded.encoding,
                },
              });
            })
            .catch((err: unknown) => {
              log.error("audio.capture", "encode_failed", err);
            });
        }

        log.debug("audio.capture", "audio_frame_tick", { ts, isSpeechNow });
      }
    } else if (msg.type === "pcm_16k") {
      const { samples, ts } = msg as Pcm16kMessage;
      // Forward to VAD worker.
      vadWorker.postMessage({ type: "infer", samples, ts }, [samples.buffer]);
    }
  };

  // 9. Source → worklet (terminal, no output).
  const source = context.createMediaStreamSource(stream);
  source.connect(workletNode);

  log.info("audio.capture", "capture_started");

  // 10. WS beat handler.
  const unsubBeat = wsClient.on("beat", (payload: unknown) => {
    const p = payload as { at_unix_ms: number; bpm: number };
    useAudioStore.getState().setBeatInfo({
      bpm: p.bpm,
      nextBeatTUnixMs: p.at_unix_ms + Math.round(60000 / p.bpm),
      lastBeatAtMs: p.at_unix_ms,
    });
  });

  // 11. Stop handle.
  handle = {
    stop() {
      unsubBeat();
      workletNode.disconnect();
      source.disconnect();
      for (const track of stream.getTracks()) track.stop();
      vadWorker.terminate();
      void context.close();
      handle = null;
      useAudioStore.getState().reset();
      log.info("audio.capture", "capture_stopped");
    },
  };

  return handle;
}

/** Stop the capture session if running. No-op if not started. */
export function stopCapture(): void {
  handle?.stop();
}
