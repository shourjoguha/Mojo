/**
 * Audio capture — getUserMedia + AudioContext + mounts AudioWorklet.
 * Called once on user gesture (mic permission prompt). Stream is cached.
 *
 * TODO(M2): Wire Silero VAD ONNX session init inside the worklet.
 * TODO(M2): Wire Meyda feature extraction inside the worklet.
 * TODO(M2): Forward feature messages to audioStore.
 * TODO(M2): Connect WS client for Opus chunk forwarding.
 */
import { log } from "@/debug/logger";
import { useAudioStore } from "@/audio/store";
import type { AudioConfig } from "@/config/schema";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface FeaturesMessage {
  type: "features";
  energy: number;
  spectralCentroid: number;
  melBands: Float32Array;
  onsetDetected: boolean;
  isSpeech: boolean;
  ts: number;
}

type WorkletMessage = FeaturesMessage | { type: string };

interface CaptureSession {
  stream: MediaStream;
  context: AudioContext;
  workletNode: AudioWorkletNode;
  stop: () => void;
}

// ---------------------------------------------------------------------------
// Module-level session (singleton)
// ---------------------------------------------------------------------------

let session: CaptureSession | null = null;

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Request microphone access and start the AudioWorklet pipeline.
 * Safe to call multiple times — returns the existing session if already running.
 *
 * @param audioCfg — from config.audio (capture settings + feature params)
 */
export async function startCapture(
  audioCfg: AudioConfig
): Promise<CaptureSession> {
  if (session !== null) return session;

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        sampleRate: audioCfg.capture.sample_rate,
        echoCancellation: audioCfg.capture.echo_cancellation,
        noiseSuppression: audioCfg.capture.noise_suppression,
        autoGainControl: audioCfg.capture.auto_gain_control,
        channelCount: 1,
      },
    });
  } catch (err) {
    log.error("audio.capture", "permission_denied", err);
    throw err;
  }

  log.info("audio.capture", "mic_permission_granted");

  const context = new AudioContext({
    sampleRate: audioCfg.capture.sample_rate,
    latencyHint: "interactive",
  });

  // Vite serves the worklet file at its module URL in dev.
  // In prod, the built JS is served from /assets/.
  const workletUrl = new URL("./vad-worklet.ts", import.meta.url).href;

  try {
    await context.audioWorklet.addModule(workletUrl);
  } catch (err) {
    log.error("audio.capture", "worklet_load_failed", err);
    throw err;
  }

  const workletNode = new AudioWorkletNode(context, "mojo-audio-processor");

  // Handle feature messages from the worklet.
  workletNode.port.onmessage = (ev: MessageEvent<WorkletMessage>) => {
    const msg = ev.data;
    if (msg.type === "features") {
      const f = msg as FeaturesMessage;
      useAudioStore.getState().setFeatures({
        energy: f.energy,
        spectralCentroid: f.spectralCentroid,
        isSpeech: f.isSpeech,
        onsetAtMs: f.onsetDetected ? Date.now() : null,
        melBands: f.melBands,
      });
    }
    // TODO(M2): handle opus_chunk messages → WS client send
  };

  const source = context.createMediaStreamSource(stream);
  source.connect(workletNode);
  // workletNode is not connected to destination — we only want processing, not playback.

  log.info("audio.capture", "worklet_started");

  session = {
    stream,
    context,
    workletNode,
    stop() {
      workletNode.disconnect();
      source.disconnect();
      for (const track of stream.getTracks()) track.stop();
      void context.close();
      session = null;
      useAudioStore.getState().reset();
      log.info("audio.capture", "capture_stopped");
    },
  };

  return session;
}

/** Stop the capture session if running. No-op if not started. */
export function stopCapture(): void {
  session?.stop();
}
