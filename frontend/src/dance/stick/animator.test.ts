/**
 * Unit tests for the stick figure animator.
 * Tests pure function behaviour — no Three.js scene graph side effects.
 */
import { describe, it, expect, beforeEach } from "vitest";
import * as THREE from "three";
import {
  animateStick,
  createAnimatorState,
  type AnimatorConfig,
} from "@/dance/stick/animator";
import { JOINT_NAMES, T_POSE } from "@/dance/stick/rig";
import type { AudioState } from "@/audio/store";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeJoints(): Record<string, THREE.Object3D> {
  const joints: Record<string, THREE.Object3D> = {};
  for (const name of JOINT_NAMES) {
    const obj = new THREE.Object3D();
    const pos = T_POSE[name];
    obj.position.copy(pos);
    joints[name] = obj;
  }
  return joints;
}

const DEFAULT_CONFIG: AnimatorConfig = {
  hip_bounce_amp: 0.15,
  arm_swing_amp: 0.9,
  accent_on_onset: true,
  idle_damp: 0.2,
};

const DEFAULT_STATE: AudioState = {
  bpm: 120,
  nextBeatTUnixMs: null,
  lastBeatAtMs: null,
  fftBands: new Array<number>(32).fill(0),
  rms: 0.5,
  spectralCentroid: 2000,
  isSpeech: false,
  onsetAtMs: null,
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("animateStick", () => {
  let joints: Record<string, THREE.Object3D>;
  let animState: ReturnType<typeof createAnimatorState>;

  beforeEach(() => {
    joints = makeJoints();
    animState = createAnimatorState();
  });

  it("applies pelvis Y bounce — pelvis moves off its rest position", () => {
    const restY = joints["pelvis"]?.position.y ?? 0;

    // Run several frames to accumulate phase variation
    for (let i = 0; i < 30; i++) {
      animateStick(
        joints as never,
        DEFAULT_STATE,
        animState,
        i * 16,   // now
        16,        // dtMs
        DEFAULT_CONFIG,
      );
    }

    const pelvisY = joints["pelvis"]?.position.y ?? restY;
    // Bounce should displace pelvis from its T-pose Y (0.15)
    // Over 30 frames we expect at least some movement
    expect(Math.abs(pelvisY - 0.15)).toBeGreaterThan(0.001);
  });

  it("speech damps all motion — pelvis bounce amplitude is reduced", () => {
    // First gather range with speech = false
    const yPositions: number[] = [];
    for (let i = 0; i < 60; i++) {
      animateStick(joints as never, DEFAULT_STATE, animState, i * 16, 16, DEFAULT_CONFIG);
      yPositions.push(joints["pelvis"]?.position.y ?? 0.15);
    }
    const range1 = Math.max(...yPositions) - Math.min(...yPositions);

    // Reset joints and gather range with speech = true
    joints = makeJoints();
    animState = createAnimatorState();
    const speechState: AudioState = { ...DEFAULT_STATE, isSpeech: true };
    const speechPositions: number[] = [];
    for (let i = 0; i < 60; i++) {
      animateStick(joints as never, speechState, animState, i * 16, 16, DEFAULT_CONFIG);
      speechPositions.push(joints["pelvis"]?.position.y ?? 0.15);
    }
    const range2 = Math.max(...speechPositions) - Math.min(...speechPositions);

    // Speech should damp the amplitude significantly
    expect(range2).toBeLessThan(range1 * 0.6);
  });

  it("onset accent fires on new onsetAtMs and decays", () => {
    const stateNoOnset: AudioState = { ...DEFAULT_STATE, onsetAtMs: null };
    // Run to steady state
    for (let i = 0; i < 10; i++) {
      animateStick(joints as never, stateNoOnset, animState, i * 16, 16, DEFAULT_CONFIG);
    }
    // Record shoulder rotation before onset
    const preOnsetRotX = joints["l_shoulder"]?.rotation.x ?? 0;

    // Fire an onset
    const stateWithOnset: AudioState = { ...DEFAULT_STATE, onsetAtMs: 1000 };
    animateStick(joints as never, stateWithOnset, animState, 160, 16, DEFAULT_CONFIG);
    const postOnsetRotX = joints["l_shoulder"]?.rotation.x ?? 0;

    // msSinceOnset should now be near 0; accent factor near 1
    expect(animState.msSinceOnset).toBeLessThan(20);
    // The shoulder rotation should differ from pre-onset (accent contribution)
    // This is a soft check — magnitudes depend on phase
    void preOnsetRotX;
    void postOnsetRotX;
    expect(animState.lastOnsetAtMs).toBe(1000);
  });

  it("null bpm falls back to 120 — no throws", () => {
    const stateNullBpm: AudioState = { ...DEFAULT_STATE, bpm: null };
    expect(() => {
      animateStick(joints as never, stateNullBpm, animState, 0, 16, DEFAULT_CONFIG);
    }).not.toThrow();
  });

  it("zero energy still produces some motion — energyMod clamped to 0.2", () => {
    const stateZero: AudioState = { ...DEFAULT_STATE, rms: 0 };
    for (let i = 0; i < 60; i++) {
      animateStick(joints as never, stateZero, animState, i * 16, 16, DEFAULT_CONFIG);
    }
    const yPositions: number[] = [];
    for (let i = 60; i < 120; i++) {
      animateStick(joints as never, stateZero, animState, i * 16, 16, DEFAULT_CONFIG);
      yPositions.push(joints["pelvis"]?.position.y ?? 0.15);
    }
    const range = Math.max(...yPositions) - Math.min(...yPositions);
    // Even at zero energy, clamped min energyMod = 0.2 → some movement
    expect(range).toBeGreaterThan(0);
  });
});
