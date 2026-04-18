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
// AudioState — mirrors the interface in .claude/04_dance_engine.md
// ---------------------------------------------------------------------------

export interface AudioState {
  /** BPM detected by BeatNet (backend). null until first beat event arrives. */
  bpm: number | null;
  /** Unix-ms timestamp of the next predicted beat. null until first beat event. */
  nextBeatTUnixMs: number | null;
  /** RMS-derived energy, 0..1. Updated each AudioWorklet feature frame. */
  energy: number;
  /** Spectral centroid in Hz, 0..nyquist. Updated each feature frame. */
  spectralCentroid: number;
  /** True when Silero VAD detects speech (with hangover applied). */
  isSpeech: boolean;
  /** Unix-ms of the last detected onset. null if no onset yet this session. */
  onsetAtMs: number | null;
  /**
   * 32-band Mel FFT magnitude array (0..1 per band).
   * Preallocated Float32Array — mutate in place inside the store action to avoid GC.
   */
  melBands: Float32Array;
  /** Genre string from backend classifier (v2). null in v1. */
  genre: string | null;
  /** Mood string from backend classifier (v2). null in v1. */
  mood: string | null;
}

interface AudioActions {
  /** Partial update from the AudioWorklet feature message. */
  setFeatures(features: {
    energy: number;
    spectralCentroid: number;
    isSpeech: boolean;
    onsetAtMs: number | null;
    melBands: Float32Array;
  }): void;
  /** Update from the backend beat-event WebSocket message. */
  setBeatInfo(info: { bpm: number; nextBeatTUnixMs: number }): void;
  /** Reset to initial state (e.g. on mic permission revoke). */
  reset(): void;
}

type AudioStore = AudioState & AudioActions;

const INITIAL_STATE: AudioState = {
  bpm: null,
  nextBeatTUnixMs: null,
  energy: 0,
  spectralCentroid: 0,
  isSpeech: false,
  onsetAtMs: null,
  melBands: new Float32Array(32),
  genre: null,
  mood: null,
};

export const useAudioStore = create<AudioStore>()((set) => ({
  ...INITIAL_STATE,

  setFeatures({ energy, spectralCentroid, isSpeech, onsetAtMs, melBands }) {
    // Produce a new melBands copy so Zustand equality check fires for subscribers.
    const newBands = new Float32Array(melBands);
    set({ energy, spectralCentroid, isSpeech, onsetAtMs, melBands: newBands });
  },

  setBeatInfo({ bpm, nextBeatTUnixMs }) {
    set({ bpm, nextBeatTUnixMs });
  },

  reset() {
    set({ ...INITIAL_STATE, melBands: new Float32Array(32) });
  },
}));
