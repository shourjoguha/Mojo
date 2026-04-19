/**
 * Stick figure procedural animator.
 * Pure function: given current AudioState + timing, mutates joint transforms.
 * No Three.js scene graph side effects beyond joint .position / .rotation.
 *
 * See .claude/04_dance_engine.md §Stick figure (v1).
 */
import * as THREE from "three";
import type { AudioState } from "@/audio/store";
import type { JointName } from "@/dance/stick/rig";

// ---------------------------------------------------------------------------
// Config subset passed to the animator
// ---------------------------------------------------------------------------

export interface AnimatorConfig {
  hip_bounce_amp: number;
  arm_swing_amp: number;
  accent_on_onset: boolean;
  idle_damp: number;
}

// ---------------------------------------------------------------------------
// Mutable animator state (persisted across frames)
// ---------------------------------------------------------------------------

export interface AnimatorState {
  /** Unix-ms of the last onset we already accounted for. */
  lastOnsetAtMs: number | null;
  /** ms elapsed since most recent onset (for exponential decay accent). */
  msSinceOnset: number;
  /** Which leg lifts on odd beats (false = left, true = right). */
  legToggle: boolean;
  /** Beat count for alternating leg lift. */
  lastBeatPhaseFloor: number;
}

export function createAnimatorState(): AnimatorState {
  return {
    lastOnsetAtMs: null,
    msSinceOnset: Infinity,
    legToggle: false,
    lastBeatPhaseFloor: -1,
  };
}

// ---------------------------------------------------------------------------
// Reusable scratch objects — allocated once, reused per call.
// ---------------------------------------------------------------------------

const _euler = new THREE.Euler();

// ---------------------------------------------------------------------------
// Animator
// ---------------------------------------------------------------------------

const TWO_PI = Math.PI * 2;
const FALLBACK_BPM = 120;
const ACCENT_DECAY_MS = 150;

/**
 * Apply procedural animation to joints for the current frame.
 * @param joints  - Record<JointName, THREE.Object3D>
 * @param state   - latest AudioState snapshot
 * @param animState - mutable animator bookkeeping (updated in place)
 * @param now     - DOMHighResTimeStamp from performance.now()
 * @param dtMs    - frame delta in ms
 * @param config  - dance.stick config block
 */
export function animateStick(
  joints: Record<JointName, THREE.Object3D>,
  state: AudioState,
  animState: AnimatorState,
  now: DOMHighResTimeStamp,
  dtMs: number,
  config: AnimatorConfig,
): void {
  // --- Beat phase -------------------------------------------------------
  const bpm = state.bpm ?? FALLBACK_BPM;
  const beatPeriodMs = 60_000 / bpm;

  // Compute phase from lastBeatAtMs if available, otherwise use wall clock.
  // audioStore tracks nextBeatTUnixMs; derive lastBeat from that.
  const nowUnixMs = Date.now();
  const nextBeat = state.nextBeatTUnixMs;
  let phase: number;
  if (nextBeat !== null) {
    const msUntilNextBeat = nextBeat - nowUnixMs;
    // phase is 0 at last beat, 1 at next beat
    phase = 1 - Math.min(msUntilNextBeat / beatPeriodMs, 1);
    if (phase < 0) phase = 0;
  } else {
    // Fallback: free-running at 120 BPM
    phase = ((now / beatPeriodMs) % 1 + 1) % 1;
  }

  // --- Onset accent -----------------------------------------------------
  if (config.accent_on_onset && state.onsetAtMs !== null && state.onsetAtMs !== animState.lastOnsetAtMs) {
    animState.lastOnsetAtMs = state.onsetAtMs;
    animState.msSinceOnset = 0;

    // Toggle leg on beat
    const phaseFloor = Math.floor(phase * 2);
    if (phaseFloor !== animState.lastBeatPhaseFloor) {
      animState.legToggle = !animState.legToggle;
      animState.lastBeatPhaseFloor = phaseFloor;
    }
  }
  animState.msSinceOnset += dtMs;

  const accentFactor = animState.msSinceOnset < ACCENT_DECAY_MS
    ? Math.exp(-animState.msSinceOnset / ACCENT_DECAY_MS)
    : 0;

  // --- Energy modulation -----------------------------------------------
  const energy = Math.max(0, Math.min(1, state.rms));
  let energyMod = Math.max(0.2, Math.min(1.6, 0.4 + energy * 1.2));

  // Speech damping
  if (state.isSpeech) {
    energyMod *= config.idle_damp;
  }

  // --- Hip/pelvis bounce -----------------------------------------------
  const hipY = config.hip_bounce_amp * Math.sin(TWO_PI * phase) * energyMod;
  const pelvis = joints["pelvis"];
  if (pelvis !== undefined) {
    pelvis.position.y = 0.15 + hipY;
  }

  // --- Head nod --------------------------------------------------------
  const head = joints["head"];
  if (head !== undefined) {
    _euler.set(Math.sin(4 * Math.PI * phase) * 0.15 * energyMod, 0, 0);
    head.rotation.copy(_euler);
  }

  // --- Arm swing (counter-phased) --------------------------------------
  const baseArmSwing = config.arm_swing_amp * Math.sin(TWO_PI * phase + Math.PI) * energyMod;
  const accentSwing = accentFactor * 0.4;

  const lShoulder = joints["l_shoulder"];
  const rShoulder = joints["r_shoulder"];
  if (lShoulder !== undefined) {
    lShoulder.rotation.x = (baseArmSwing + accentSwing) * 0.6;
  }
  if (rShoulder !== undefined) {
    rShoulder.rotation.x = -(baseArmSwing + accentSwing) * 0.6;
  }

  // --- Elbow bend ------------------------------------------------------
  const elbowBend = 0.15 + 0.1 * Math.abs(Math.sin(TWO_PI * phase)) * energyMod;
  const lElbow = joints["l_elbow"];
  const rElbow = joints["r_elbow"];
  if (lElbow !== undefined) lElbow.rotation.x = elbowBend;
  if (rElbow !== undefined) rElbow.rotation.x = elbowBend;

  // --- Knee lift (alternating every beat) ------------------------------
  const liftAmp = 0.18 * energyMod;
  const liftWave = Math.max(0, Math.sin(TWO_PI * phase));

  const lKnee = joints["l_knee"];
  const rKnee = joints["r_knee"];
  if (lKnee !== undefined) {
    lKnee.rotation.x = animState.legToggle ? liftAmp * liftWave : 0;
  }
  if (rKnee !== undefined) {
    rKnee.rotation.x = animState.legToggle ? 0 : liftAmp * liftWave;
  }

  // --- Torso sway (subtle counter-swing to hips) -----------------------
  const torso = joints["torso"];
  if (torso !== undefined) {
    torso.rotation.z = -Math.sin(TWO_PI * phase) * 0.06 * energyMod;
  }

  void now; // used via phase calculation above
}
