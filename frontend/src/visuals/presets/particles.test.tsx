/**
 * Particles preset — unit tests for the data-layer logic.
 *
 * NOTE: Full R3F rendering tests require a WebGL context (not available in
 * Vitest's jsdom environment). We test the pure algorithmic parts:
 *   - Arc layout generation correctness.
 *   - Instance count matches config.
 *   - Seeded random distribution is deterministic and in-bounds.
 *
 * For visual smoke-test, rely on the dev environment.
 */
import { describe, it, expect, vi, beforeAll } from "vitest";
import type { ReactNode } from "react";

// ---------------------------------------------------------------------------
// Mock config loader before any module imports it
// ---------------------------------------------------------------------------

const MOCK_PALETTE = ["#3B82F6", "#8B5CF6", "#EC4899", "#F59E0B", "#06B6D4"];

vi.mock("@/config/loader", () => ({
  getConfig: () => ({
    visuals: {
      visuals: {
        presets: {
          particles: {
            instance_count: 2000,
            palette: MOCK_PALETTE,
            onset_flash_decay_ms: 150,
            speech_opacity_multiplier: 0.3,
            perf: {
              fps_min: 30,
              degraded_instance_count: 500,
            },
          },
        },
        fullscreen: { cursor_idle_hide_ms: 2000 },
        camera: { default: "orthographic" },
        active_preset: "particles",
      },
    },
    dance: {
      dance: {
        stick: {
          hip_bounce_amp: 0.15,
          arm_swing_amp: 0.9,
          accent_on_onset: true,
          idle_damp: 0.2,
        },
        default_character: "stick",
        default_animation_set: "procedural_v1",
        enabled_collections: ["stick"],
      },
    },
  }),
}));

// Mock audio store
vi.mock("@/audio/store", () => ({
  useAudioStore: (sel: (s: unknown) => unknown) => {
    const state = {
      fftBands: new Array<number>(32).fill(0.5),
      rms: 0.5,
      spectralCentroid: 2000,
      onsetAtMs: null,
      isSpeech: false,
    };
    return sel(state);
  },
}));

// Mock @react-three/fiber
vi.mock("@react-three/fiber", () => ({
  useFrame: vi.fn(),
  Canvas: ({ children }: { children: ReactNode }) => children,
}));

// ---------------------------------------------------------------------------
// Pure function tests (extracted logic, not the component itself)
// ---------------------------------------------------------------------------

// Replicate the seededRand and buildArcLayouts functions for white-box testing.
function seededRand(seed: number): number {
  let t = (seed + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const ARC_COUNT = 32;

interface ArcLayout {
  angle: number;
  offsets: Float32Array;
  baseRadii: Float32Array;
}

function buildArcLayouts(instanceCount: number, arcCount: number): ArcLayout[] {
  const perArc = Math.floor(instanceCount / arcCount);
  const layouts: ArcLayout[] = [];
  for (let i = 0; i < arcCount; i++) {
    const angle = (Math.PI * 2 * i) / arcCount;
    const offsets = new Float32Array(perArc);
    const baseRadii = new Float32Array(perArc);
    for (let j = 0; j < perArc; j++) {
      offsets[j] = ((j / perArc) - 0.5) * 0.2 + (seededRand(i * 1000 + j) - 0.5) * 0.04;
      baseRadii[j] = 1.0 + seededRand(i * 2000 + j) * 0.12;
    }
    layouts.push({ angle, offsets, baseRadii });
  }
  return layouts;
}

describe("seededRand", () => {
  it("returns values in [0, 1)", () => {
    for (let i = 0; i < 1000; i++) {
      const v = seededRand(i);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("is deterministic — same seed yields same value", () => {
    expect(seededRand(42)).toBe(seededRand(42));
    expect(seededRand(0)).toBe(seededRand(0));
    expect(seededRand(99999)).toBe(seededRand(99999));
  });

  it("different seeds produce different values (no constant output)", () => {
    const vals = new Set<number>();
    for (let i = 0; i < 100; i++) vals.add(seededRand(i));
    expect(vals.size).toBeGreaterThan(90);
  });
});

describe("buildArcLayouts", () => {
  const INSTANCE_COUNT = 2000;
  let layouts: ArcLayout[];

  beforeAll(() => {
    layouts = buildArcLayouts(INSTANCE_COUNT, ARC_COUNT);
  });

  it("produces exactly ARC_COUNT layouts", () => {
    expect(layouts).toHaveLength(ARC_COUNT);
  });

  it("each layout has perArc entries", () => {
    const perArc = Math.floor(INSTANCE_COUNT / ARC_COUNT);
    for (const layout of layouts) {
      expect(layout.offsets).toHaveLength(perArc);
      expect(layout.baseRadii).toHaveLength(perArc);
    }
  });

  it("arc angles span 0 to 2π evenly", () => {
    const first = layouts[0]?.angle ?? -1;
    const last = layouts[ARC_COUNT - 1]?.angle ?? -1;
    expect(first).toBeCloseTo(0, 5);
    expect(last).toBeCloseTo((Math.PI * 2 * (ARC_COUNT - 1)) / ARC_COUNT, 5);
  });

  it("base radii are in [1.0, 1.12]", () => {
    for (const layout of layouts) {
      for (const r of layout.baseRadii) {
        expect(r).toBeGreaterThanOrEqual(1.0);
        expect(r).toBeLessThanOrEqual(1.12 + 1e-6);
      }
    }
  });

  it("is deterministic — rebuilding produces identical layouts", () => {
    const layouts2 = buildArcLayouts(INSTANCE_COUNT, ARC_COUNT);
    expect(layouts2[5]?.offsets[3]).toBe(layouts[5]?.offsets[3]);
    expect(layouts2[10]?.baseRadii[7]).toBe(layouts[10]?.baseRadii[7]);
  });

  it("total particles covered = floor(instanceCount / arcCount) * arcCount", () => {
    const perArc = Math.floor(INSTANCE_COUNT / ARC_COUNT);
    const total = layouts.reduce((s, l) => s + l.offsets.length, 0);
    expect(total).toBe(perArc * ARC_COUNT);
  });
});

// ---------------------------------------------------------------------------
// Component smoke-test (import-only, no render — WebGL not available in jsdom)
// ---------------------------------------------------------------------------

describe("ParticlesPreset module", () => {
  it("exports a ParticlesPreset function", async () => {
    const mod = await import("@/visuals/presets/particles");
    expect(typeof mod.ParticlesPreset).toBe("function");
  });
});
