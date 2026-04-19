/**
 * features.test.ts — unit tests for the Meyda wrapper.
 *
 * Tests: sine wave → spectral centroid near expected freq, rms matches amplitude.
 */
import { describe, it, expect } from "vitest";
import { createAnalyser } from "./features";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Generate a mono sine wave at `freq` Hz, `length` samples, `sampleRate` Hz. */
function sineWave(freq: number, length: number, sampleRate: number, amplitude = 1.0): Float32Array {
  const buf = new Float32Array(length);
  const omega = (2 * Math.PI * freq) / sampleRate;
  for (let i = 0; i < length; i++) {
    buf[i] = amplitude * Math.sin(omega * i);
  }
  return buf;
}

// ---------------------------------------------------------------------------
// Constants matching default config
// ---------------------------------------------------------------------------

const SAMPLE_RATE = 48000;
const BUFFER_SIZE = 1024;
const BANDS = 32;
const ONSET_THRESHOLD = 1.5;

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("createAnalyser", () => {
  it("returns fftBands array of correct length", () => {
    const analyser = createAnalyser(BUFFER_SIZE, SAMPLE_RATE, BANDS, ONSET_THRESHOLD);
    const signal = sineWave(1000, BUFFER_SIZE, SAMPLE_RATE);
    const { fftBands } = analyser.extract(signal);
    expect(fftBands).toHaveLength(BANDS);
  });

  it("rms matches signal amplitude approximately", () => {
    const analyser = createAnalyser(BUFFER_SIZE, SAMPLE_RATE, BANDS, ONSET_THRESHOLD);
    const amplitude = 0.5;
    const signal = sineWave(440, BUFFER_SIZE, SAMPLE_RATE, amplitude);
    const { rms } = analyser.extract(signal);
    // RMS of a sine wave = amplitude / sqrt(2) ≈ 0.354. Meyda applies a Hann
    // window internally which attenuates RMS by ~sqrt(3/8) ≈ 0.612, so the
    // observed value is ≈ 0.216. Assert within a broad window that covers
    // both windowed and unwindowed implementations.
    const expectedRms = amplitude / Math.SQRT2;
    expect(rms).toBeGreaterThan(expectedRms * 0.5);
    expect(rms).toBeLessThan(expectedRms * 1.15);
  });

  it("spectral centroid is near the sine frequency", () => {
    const analyser = createAnalyser(BUFFER_SIZE, SAMPLE_RATE, BANDS, ONSET_THRESHOLD);
    const targetFreq = 2000; // Hz
    const signal = sineWave(targetFreq, BUFFER_SIZE, SAMPLE_RATE);
    const { spectralCentroid } = analyser.extract(signal);
    // Allow ±500 Hz tolerance given linear binning.
    expect(spectralCentroid).toBeGreaterThan(targetFreq - 500);
    expect(spectralCentroid).toBeLessThan(targetFreq + 500);
  });

  it("onset is false on steady-state signal (second frame, same sine)", () => {
    const analyser = createAnalyser(BUFFER_SIZE, SAMPLE_RATE, BANDS, ONSET_THRESHOLD);
    const signal = sineWave(440, BUFFER_SIZE, SAMPLE_RATE);
    analyser.extract(signal); // prime prevSpectrum
    const { onset } = analyser.extract(signal); // identical frame → no flux
    expect(onset).toBe(false);
  });

  it("onset may be true when signal changes abruptly", () => {
    const analyser = createAnalyser(BUFFER_SIZE, SAMPLE_RATE, BANDS, ONSET_THRESHOLD);
    const silence = new Float32Array(BUFFER_SIZE); // zeroed
    analyser.extract(silence); // prime with silence
    const loud = sineWave(1000, BUFFER_SIZE, SAMPLE_RATE, 1.0);
    const { onset } = analyser.extract(loud);
    expect(onset).toBe(true);
  });

  it("fftBands values are non-negative", () => {
    const analyser = createAnalyser(BUFFER_SIZE, SAMPLE_RATE, BANDS, ONSET_THRESHOLD);
    const signal = sineWave(500, BUFFER_SIZE, SAMPLE_RATE);
    const { fftBands } = analyser.extract(signal);
    for (const band of fftBands) {
      expect(band).toBeGreaterThanOrEqual(0);
    }
  });
});
