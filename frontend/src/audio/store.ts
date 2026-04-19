/**
 * Zustand audio store — single source of truth for all real-time audio state.
 * Written by audio/capture.ts (FFT / VAD) and ws/client.ts (beat grid from BeatNet).
 * Read by VisualEngine and DanceScheduler via selectors (not whole-store subscription).
 *
 * Selectors example:
 *   const bpm = useAudioStore(s => s.bpm);
 */
import { create } from "zustand";

// ---------------------------------------------------------------------------
// AudioState
// ---------------------------------------------------------------------------

export interface AudioState {
  /** 32-band mel-ish FFT magnitude array (linear). */
  fftBands: number[];
  /** RMS energy, 0..1. Updated each AudioWorklet feature frame. */
  rms: number;
  /** Spectral centroid in Hz. Updated each feature frame. */
  spectralCentroid: number;
  /** Unix-ms of the last detected onset. null if no onset this session. */
  onsetAtMs: number | null;
  /** True when Silero VAD detects speech (with hangover applied). */
  isSpeech: boolean;
  /** BPM detected by BeatNet (backend). null until first beat event arrives. */
  bpm: number | null;
  /** Unix-ms timestamp of the next predicted beat. null until first beat event. */
  nextBeatTUnixMs: number | null;
  /** Unix-ms of the most recent beat. null until first beat event. */
  lastBeatAtMs: number | null;
}

interface AudioActions {
  /** Partial update from the AudioWorklet feature message. */
  setFeatures(features: {
    fftBands: number[];
    rms: number;
    spectralCentroid: number;
    onsetAtMs: number | null;
    isSpeech: boolean;
  }): void;
  /** Update from the backend beat WebSocket message. */
  setBeatInfo(info: {
    bpm: number;
    nextBeatTUnixMs: number;
    lastBeatAtMs: number;
  }): void;
  /** Reset to initial state (e.g. on mic stop). */
  reset(): void;
}

type AudioStore = AudioState & AudioActions;

const INITIAL_STATE: AudioState = {
  fftBands: new Array<number>(32).fill(0),
  rms: 0,
  spectralCentroid: 0,
  onsetAtMs: null,
  isSpeech: false,
  bpm: null,
  nextBeatTUnixMs: null,
  lastBeatAtMs: null,
};

export const useAudioStore = create<AudioStore>()((set) => ({
  ...INITIAL_STATE,

  setFeatures({ fftBands, rms, spectralCentroid, onsetAtMs, isSpeech }) {
    // Produce new array reference so Zustand equality check fires for subscribers.
    set({
      fftBands: [...fftBands],
      rms,
      spectralCentroid,
      onsetAtMs,
      isSpeech,
    });
  },

  setBeatInfo({ bpm, nextBeatTUnixMs, lastBeatAtMs }) {
    set({ bpm, nextBeatTUnixMs, lastBeatAtMs });
  },

  reset() {
    set({ ...INITIAL_STATE, fftBands: new Array<number>(32).fill(0) });
  },
}));

// ---------------------------------------------------------------------------
// Selectors — stable references; import these in consumers.
// ---------------------------------------------------------------------------

export const selectIsSpeech = (s: AudioState): boolean => s.isSpeech;
export const selectFftBands = (s: AudioState): number[] => s.fftBands;
export const selectRms = (s: AudioState): number => s.rms;
export const selectSpectralCentroid = (s: AudioState): number =>
  s.spectralCentroid;
export const selectBpm = (s: AudioState): number | null => s.bpm;
export const selectNextBeatTUnixMs = (s: AudioState): number | null =>
  s.nextBeatTUnixMs;
export const selectLastBeatAtMs = (s: AudioState): number | null =>
  s.lastBeatAtMs;
export const selectOnsetAtMs = (s: AudioState): number | null => s.onsetAtMs;
