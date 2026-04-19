/**
 * Stick figure scheduler — v1 procedural implementation.
 * 15-joint skeleton built from Three.js primitives; animated via sinusoidal oscillators
 * driven by {bpm, energy, nextBeatTUnixMs} from audioStore.
 *
 * See .claude/04_dance_engine.md §Stick figure (v1).
 */
import * as THREE from "three";
import {
  registerScheduler,
  type DanceScheduler,
  type AudioState,
} from "@/dance/scheduler";
import { getConfig } from "@/config/loader";
import { log } from "@/debug/logger";
import { createStickRig, type StickRig } from "@/dance/stick/rig";
import {
  animateStick,
  createAnimatorState,
  type AnimatorState,
} from "@/dance/stick/animator";

// ---------------------------------------------------------------------------
// Scheduler implementation
// ---------------------------------------------------------------------------

class StickScheduler implements DanceScheduler {
  readonly id = "stick";

  private readonly rig: StickRig;
  private readonly animState: AnimatorState;
  private _charId = "stick";
  private _state: AudioState = {
    bpm: null,
    nextBeatTUnixMs: null,
    lastBeatAtMs: null,
    fftBands: new Array<number>(32).fill(0),
    rms: 0,
    spectralCentroid: 0,
    isSpeech: false,
    onsetAtMs: null,
  };

  constructor() {
    // Read stick color from config palette (first entry).
    const cfg = getConfig();
    const paletteHex = cfg.visuals.visuals.presets.particles.palette[0] ?? "#3B82F6";
    const color = new THREE.Color(paletteHex).getHex();

    this.rig = createStickRig(color);
    this.animState = createAnimatorState();
    log.debug("dance.stick", "rig_created");
  }

  /** Expose the rig root so DanceStage can mount it via <primitive>. */
  getRig(): THREE.Object3D {
    return this.rig.root;
  }

  setCharacter(charId: string): void {
    this._charId = charId;
    log.debug("dance.stick", "character_set", { charId });
  }

  updateState(state: AudioState): void {
    this._state = state;
  }

  tick(dtMs: number): void {
    const cfg = getConfig();
    const stickCfg = cfg.dance.dance.stick;

    animateStick(
      this.rig.joints,
      this._state,
      this.animState,
      performance.now(),
      dtMs,
      {
        hip_bounce_amp: stickCfg.hip_bounce_amp,
        arm_swing_amp: stickCfg.arm_swing_amp,
        accent_on_onset: stickCfg.accent_on_onset,
        idle_damp: stickCfg.idle_damp,
      },
    );

    this.rig.update();
  }

  dispose(): void {
    this.rig.dispose();
    log.debug("dance.stick", "disposed");
  }
}

// ---------------------------------------------------------------------------
// Factory + auto-registration
// ---------------------------------------------------------------------------

export function createStickScheduler(): DanceScheduler {
  return new StickScheduler();
}

registerScheduler("stick", createStickScheduler);
