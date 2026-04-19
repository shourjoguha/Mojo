/**
 * Meyda wrapper for audio feature extraction.
 * Computes FFT-derived features: RMS, spectral centroid, mel-ish bands, onset.
 *
 * Usage:
 *   const analyser = createAnalyser(1024, 48000, 32, 1.5);
 *   const features = analyser.extract(pcmFloat32Array);
 */
import Meyda from "meyda";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface AudioFeatures {
  /** 32-band mel-ish FFT magnitudes (linear binning from amplitude spectrum). */
  fftBands: number[];
  /** RMS energy, 0..1. */
  rms: number;
  /** Spectral centroid in Hz. */
  spectralCentroid: number;
  /** True if spectral-flux onset threshold was exceeded this frame. */
  onset: boolean;
}

export interface Analyser {
  extract(samples: Float32Array): AudioFeatures;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Pool amplitude spectrum bins linearly into `bands` output bands.
 * Meyda's amplitudeSpectrum is length fftSize/2.
 */
function poolBands(spectrum: Float32Array, bands: number): number[] {
  const specLen = spectrum.length;
  const result = new Array<number>(bands).fill(0);
  const step = specLen / bands;
  for (let b = 0; b < bands; b++) {
    const start = Math.floor(b * step);
    const end = Math.floor((b + 1) * step);
    let sum = 0;
    for (let i = start; i < end; i++) {
      sum += spectrum[i] ?? 0;
    }
    result[b] = end > start ? sum / (end - start) : 0;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Create a stateful feature analyser.
 *
 * @param bufferSize     — FFT window size (from config.audio.features.fft_size, typically 1024)
 * @param sampleRate     — sample rate in Hz (from config.audio.capture.sample_rate, typically 48000)
 * @param bands          — number of output FFT bands (from config.audio.features.mel_bands, typically 32)
 * @param onsetThreshold — spectral-flux threshold multiplier (from config.audio.features.onset.threshold)
 */
export function createAnalyser(
  bufferSize: number,
  sampleRate: number,
  bands: number,
  onsetThreshold: number
): Analyser {
  let prevSpectrum: Float32Array | null = null;

  // Meyda.createMeydaAnalyzer requires an AudioContext in browser — we use the
  // offline extraction API instead, which does not need a context.
  // Meyda.extract() accepts a signal array + feature list and sampleRate option.

  function extract(samples: Float32Array): AudioFeatures {
    // Cast to allow Meyda's signal input (accepts typed array).
    const signal = samples as unknown as number[];

    const meydaResult = Meyda.extract(
      ["amplitudeSpectrum", "rms", "spectralCentroid"],
      signal,
      { bufferSize, sampleRate } as unknown as Parameters<typeof Meyda.extract>[2]
    ) as {
      amplitudeSpectrum?: Float32Array;
      rms?: number;
      spectralCentroid?: number;
    } | null;

    const spectrum = meydaResult?.amplitudeSpectrum ?? new Float32Array(bufferSize / 2);
    const rms = meydaResult?.rms ?? 0;
    // Meyda returns centroid in bins; convert to Hz.
    const centroidBin = meydaResult?.spectralCentroid ?? 0;
    const spectralCentroid = (centroidBin / (bufferSize / 2)) * (sampleRate / 2);

    const fftBands = poolBands(spectrum, bands);

    // Spectral flux onset: sum of positive differences between current and prev spectrum.
    let onset = false;
    if (prevSpectrum !== null && spectrum.length === prevSpectrum.length) {
      let flux = 0;
      for (let i = 0; i < spectrum.length; i++) {
        const diff = (spectrum[i] ?? 0) - (prevSpectrum[i] ?? 0);
        if (diff > 0) flux += diff;
      }
      // Normalise by spectrum length; compare against threshold.
      const normFlux = flux / spectrum.length;
      onset = normFlux > onsetThreshold;
    }

    // Clone spectrum for next frame comparison.
    prevSpectrum = new Float32Array(spectrum);

    return { fftBands, rms, spectralCentroid, onset };
  }

  return { extract };
}
