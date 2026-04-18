/**
 * UI state store — persisted selections that the shell controls.
 * Read by useMojo() to expose controls to the shell layer.
 * NOT the audio store — audio state lives in src/audio/store.ts.
 *
 * Default values are overridden at boot by loadConfig() values in main.tsx.
 */
import { create } from "zustand";

// ---------------------------------------------------------------------------
// State shape
// ---------------------------------------------------------------------------

interface UiState {
  /** ID of the active visual preset. Must match a key in visuals/registry.ts. */
  activePreset: string;
  /** ID of the active character mesh. e.g. "stick" in v1. */
  activeCharacter: string;
  /** ID of the active animation collection. e.g. "stick" in v1. */
  activeCollection: string;
  /** Whether the browser is in fullscreen mode. */
  isFullscreen: boolean;
  /** Whether the debug overlay is currently visible (toggled by Cmd+D). */
  debugOverlayVisible: boolean;
}

interface UiActions {
  setActivePreset: (id: string) => void;
  setActiveCharacter: (id: string) => void;
  setActiveCollection: (id: string) => void;
  setIsFullscreen: (v: boolean) => void;
  setDebugOverlayVisible: (v: boolean) => void;
  toggleDebugOverlay: () => void;
}

type UiStore = UiState & UiActions;

// ---------------------------------------------------------------------------
// Defaults — overridden from config in main.tsx after loadConfig() resolves.
// ---------------------------------------------------------------------------

const DEFAULTS: UiState = {
  activePreset: "particles",
  activeCharacter: "stick",
  activeCollection: "stick",
  isFullscreen: false,
  debugOverlayVisible: false,
};

export const useUiStore = create<UiStore>()((set, get) => ({
  ...DEFAULTS,

  setActivePreset: (id) => set({ activePreset: id }),
  setActiveCharacter: (id) => set({ activeCharacter: id }),
  setActiveCollection: (id) => set({ activeCollection: id }),
  setIsFullscreen: (v) => set({ isFullscreen: v }),
  setDebugOverlayVisible: (v) => set({ debugOverlayVisible: v }),
  toggleDebugOverlay: () => set({ debugOverlayVisible: !get().debugOverlayVisible }),
}));
