/**
 * Meyda wrapper for audio feature extraction.
 * Computes FFT-derived features (RMS, spectral centroid, Mel bands, onset).
 *
 * TODO(M2): Wire Meyda to the AudioWorklet's PCM output. Currently returns
 * zeroed features as a type-correct stub.
 *
 * Note: Meyda feature extraction runs inside the AudioWorklet context (off main thread).
 * This file provides the typed interface and will be imported by vad-worklet.ts in M2.
 */

export interface AudioFeatures {
  /** RMS-derived energy, 0..1. */
  energy: number;
  /** Spectral centroid in Hz. */
  spectralCentroid: number;
  /** 32-band Mel FFT magnitudes, values 0..1. */
  melBands: Float32Array;
  /** True if spectral-flux onset threshold was exceeded this frame. */
  onsetDetected: boolean;
}

/** Zeroed feature snapshot — used before real extraction is wired up. */
const ZERO_FEATURES: AudioFeatures = {
  energy: 0,
  spectralCentroid: 0,
  melBands: new Float32Array(32),
  onsetDetected: false,
};

/**
 * Extract audio features from a PCM buffer.
 *
 * TODO(M2): Replace stub with real Meyda analyser.
 * Parameters:
 *   pcm       — Float32Array of 1024 samples at 48kHz
 *   sampleRate — should match config.audio.capture.sample_rate (48000)
 *   fftSize    — from config.audio.features.fft_size (1024)
 *   melBands   — from config.audio.features.mel_bands (32)
 */
export function extractFeatures(
  _pcm: Float32Array,
  _sampleRate: number,
  _fftSize: number,
  _melBands: number
): AudioFeatures {
  // TODO(M2): Instantiate Meyda analyser with correct buffer size.
  // Return Meyda output for: rms, spectralCentroid, melBands (via mfcc or custom mapper).
  // Track previous frame magnitude for spectral-flux onset detection.
  return {
    energy: ZERO_FEATURES.energy,
    spectralCentroid: ZERO_FEATURES.spectralCentroid,
    melBands: new Float32Array(ZERO_FEATURES.melBands),
    onsetDetected: ZERO_FEATURES.onsetDetected,
  };
}
