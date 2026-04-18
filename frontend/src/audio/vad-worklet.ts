/**
 * AudioWorkletProcessor — mojo-audio-processor
 *
 * Loaded via: audioContext.audioWorklet.addModule('/src/audio/vad-worklet.js')
 * (Vite transpiles this .ts → .js at build time or dev via the worklet plugin.)
 *
 * Responsibilities (per .claude/02_audio_pipeline.md):
 *   1. Buffer 128-sample blocks into 512-sample windows for Silero VAD.
 *   2. Run Silero VAD at 16kHz (downsample 48k→16k via polyphase). TODO(M2).
 *   3. Compute Meyda features over the latest 1024-sample window. TODO(M2).
 *   4. Post {type:'features', ...} to the main thread after each feature frame.
 *   5. Every 4800 samples (100ms at 48kHz), post {type:'opus_chunk', data} for WS. TODO(M2).
 *
 * Current state (M0): buffers samples, posts zeroed feature messages.
 * All inference stubs are marked TODO(M2).
 */

// AudioWorklet global scope — declare types to satisfy TypeScript strict mode.
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>
  ): boolean;
}

declare function registerProcessor(
  name: string,
  ctor: new () => AudioWorkletProcessor
): void;

// ---------------------------------------------------------------------------
// Types for messages posted to the main thread
// ---------------------------------------------------------------------------

interface FeaturesMessage {
  type: "features";
  energy: number;
  spectralCentroid: number;
  melBands: Float32Array;
  onsetDetected: boolean;
  isSpeech: boolean;
  ts: number; // performance.now() inside the worklet
}

interface OpusChunkMessage {
  type: "opus_chunk";
  data: Uint8Array;
  ts: number;
}

type WorkletOutboundMessage = FeaturesMessage | OpusChunkMessage;

// ---------------------------------------------------------------------------
// Constants — values are passed in via port message at init time in M2.
// Defaults align with config/audio.toml defaults until config injection lands.
// ---------------------------------------------------------------------------

const SAMPLE_RATE = 48000;
const BLOCK_SIZE = 128;         // Web Audio API fixed block size
const VAD_WINDOW = 512;         // Silero expects 512 samples @ 16kHz
const FEATURE_WINDOW = 1024;    // FFT window size
const OPUS_CHUNK_SAMPLES = 4800; // 100ms @ 48kHz

// ---------------------------------------------------------------------------
// Processor
// ---------------------------------------------------------------------------

class MojoAudioProcessor extends AudioWorkletProcessor {
  private readonly sampleBuf: Float32Array;
  private samplePos = 0;

  constructor() {
    super();
    // Pre-allocate a rolling buffer large enough for one Opus chunk.
    this.sampleBuf = new Float32Array(OPUS_CHUNK_SAMPLES + FEATURE_WINDOW);
  }

  process(
    inputs: Float32Array[][],
    _outputs: Float32Array[][],
    _parameters: Record<string, Float32Array>
  ): boolean {
    const input = inputs[0]?.[0]; // mono channel
    if (input === undefined || input.length === 0) return true;

    // Accumulate samples into rolling buffer.
    for (let i = 0; i < input.length; i++) {
      const sample = input[i];
      if (sample !== undefined) {
        this.sampleBuf[this.samplePos % this.sampleBuf.length] = sample;
      }
      this.samplePos++;
    }

    // Emit feature message every FEATURE_WINDOW / BLOCK_SIZE blocks.
    // TODO(M2): Replace stub zeros with real Meyda + Silero output.
    if (this.samplePos % FEATURE_WINDOW < BLOCK_SIZE) {
      const msg: FeaturesMessage = {
        type: "features",
        energy: 0,
        spectralCentroid: 0,
        melBands: new Float32Array(32), // TODO(M2): real Mel bands
        onsetDetected: false,
        isSpeech: false, // TODO(M2): Silero VAD gate
        ts: currentTime * 1000, // worklet global `currentTime` in seconds
      };
      // Transfer the Float32Array to avoid copying
      this.port.postMessage(msg as unknown as WorkletOutboundMessage, [
        msg.melBands.buffer,
      ]);
    }

    // Opus chunk emission every 4800 samples.
    // TODO(M2): Encode PCM → Opus WASM, gate on isSpeech, post opus_chunk.
    if (this.samplePos % OPUS_CHUNK_SAMPLES < BLOCK_SIZE) {
      // Stub: no actual encoding yet
      void SAMPLE_RATE; // silence unused-var warning until M2 wires this
      void VAD_WINDOW;
    }

    return true; // keep processor alive
  }
}

registerProcessor("mojo-audio-processor", MojoAudioProcessor);
