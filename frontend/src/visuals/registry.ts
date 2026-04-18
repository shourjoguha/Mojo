/**
 * Visual preset registry — id → VisualPreset map.
 * Adding a preset: create a file under presets/<id>.tsx, then add one entry here.
 * No switch statements elsewhere. PresetHost uses this map.
 *
 * See .claude/05_visual_engine.md §Preset registry.
 */
import type { FC } from "react";
import { ParticlesPreset } from "@/visuals/presets/particles";

// ---------------------------------------------------------------------------
// VisualPreset interface
// ---------------------------------------------------------------------------

export interface VisualPreset {
  /** Stable ID matching config.visuals.active_preset and uiStore.activePreset. */
  id: string;
  /** Display label for the preset picker UI. */
  label: string;
  /** R3F component. Must read from audioStore internally via selectors. */
  Component: FC;
  /**
   * Default config merged with config.visuals.presets[id] at runtime.
   * Allows presets to declare their own required config keys.
   */
  defaultConfig?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Registry map
// ---------------------------------------------------------------------------

const presetRegistry = new Map<string, VisualPreset>();

function addPreset(preset: VisualPreset): void {
  presetRegistry.set(preset.id, preset);
}

// v1 preset
addPreset({
  id: "particles",
  label: "Particles",
  Component: ParticlesPreset,
  defaultConfig: {
    instance_count: 2000,
  },
});

// v2 presets (stubs — register when implemented):
// addPreset({ id: "plasma", label: "Plasma", Component: PlasmaPreset });
// addPreset({ id: "tunnel", label: "Tunnel", Component: TunnelPreset });

export { presetRegistry };

/** Return all registered presets as an array (stable insertion order). */
export function getAllPresets(): VisualPreset[] {
  return [...presetRegistry.values()];
}

/** Lookup a preset by id. Returns undefined if not registered. */
export function getPreset(id: string): VisualPreset | undefined {
  return presetRegistry.get(id);
}
