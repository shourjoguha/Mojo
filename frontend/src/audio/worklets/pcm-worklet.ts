/**
 * pcm-worklet.ts — AudioWorkletProcessor "pcm-processor"
 *
 * Loaded via: audioContext.audioWorklet.addModule(url)
 * This file is a standalone AudioWorklet module — NO project imports allowed.
 * Bundled separately by Vite as a worklet asset.
 *
 * Responsibilities:
 *   - Receives 128-sample blocks (stereo→mono average).
 *   - Buffers into 1024-sample frames (hop 1024).
 *   - For each 1024-sample frame:
 *     - Posts {type:"pcm_48k", samples:Float32Array(1024), ts} to main thread.
 *     - Downsamples to 16kHz via polyphase decimation (3-tap LP + pick every 3rd).
 *     - Posts {type:"pcm_16k", samples:Float32Array(512), ts} to main thread.
 *
 * Polyphase decimation-by-3 (48kHz → 16kHz):
 *   3-tap FIR low-pass coefficients tuned for fc = 6kHz/48kHz = 0.125 Nyquist.
 *   Good enough for VAD — not a hi-fi resampler.
 */

// AudioWorklet global types (no @types/audioworklet needed in worklet scope).
declare const currentTime: number;
declare function registerProcessor(
  name: string,
  ctor: new (options?: AudioWorkletNodeOptions) => AudioWorkletProcessor
): void;

declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: AudioWorkletNodeOptions);
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>
  ): boolean;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const BLOCK_SIZE = 128;       // Web Audio API fixed block size
const FRAME_SIZE = 1024;      // 48kHz frame for FFT
const DECIMATE = 3;           // 48kHz / 3 = 16kHz
const FRAME_16K = FRAME_SIZE / DECIMATE; // 512 samples at 16kHz per frame

// 3-tap low-pass FIR for anti-aliasing before decimation-by-3.
// Hann-windowed sinc at fc = 1/6 Nyquist (8kHz out of 48kHz).
const LP_A = 0.25;
const LP_B = 0.5;
const LP_C = 0.25;

// ---------------------------------------------------------------------------
// Processor
// ---------------------------------------------------------------------------

class PcmProcessor extends AudioWorkletProcessor {
  // Rolling buffer for the current 1024-sample 48kHz frame.
  private readonly buf48k: Float32Array = new Float32Array(FRAME_SIZE);
  private bufPos = 0;

  // Previous two samples for FIR (need history across frame boundaries).
  private fir0 = 0.0;
  private fir1 = 0.0;

  process(
    inputs: Float32Array[][],
    _outputs: Float32Array[][],
    _parameters: Record<string, Float32Array>
  ): boolean {
    const inputChannels = inputs[0];
    if (inputChannels === undefined || inputChannels.length === 0) return true;

    // Stereo→mono average; fall back to channel 0 if mono.
    const ch0 = inputChannels[0];
    const ch1 = inputChannels[1];
    if (ch0 === undefined) return true;

    for (let i = 0; i < BLOCK_SIZE; i++) {
      const s0 = ch0[i] ?? 0;
      const s1 = ch1 !== undefined ? (ch1[i] ?? 0) : s0;
      this.buf48k[this.bufPos] = (s0 + s1) * 0.5;
      this.bufPos++;

      if (this.bufPos === FRAME_SIZE) {
        this.emitFrame();
        this.bufPos = 0;
      }
    }

    return true;
  }

  private emitFrame(): void {
    const ts = currentTime * 1000; // ms

    // 1. Post 48kHz frame (copy so we can reuse the buffer).
    const samples48k = new Float32Array(this.buf48k);
    this.port.postMessage({ type: "pcm_48k", samples: samples48k, ts }, [
      samples48k.buffer,
    ]);

    // 2. Downsample to 16kHz via 3-tap FIR + decimation-by-3.
    const samples16k = new Float32Array(FRAME_16K);
    let out = 0;
    for (let i = 0; i < FRAME_SIZE; i++) {
      // Apply FIR using a 3-sample history window.
      const x2 = this.fir0;
      const x1 = this.fir1;
      const x0 = this.buf48k[i] ?? 0;
      this.fir0 = this.fir1;
      this.fir1 = x0;

      // Emit only every 3rd filtered sample.
      if (i % DECIMATE === 0) {
        const filtered = LP_A * x2 + LP_B * x1 + LP_C * x0;
        if (out < FRAME_16K) {
          samples16k[out] = filtered;
          out++;
        }
      }
    }

    this.port.postMessage({ type: "pcm_16k", samples: samples16k, ts }, [
      samples16k.buffer,
    ]);
  }
}

registerProcessor("pcm-processor", PcmProcessor);
