/**
 * Stick figure scheduler — v1 procedural implementation.
 * 15-joint skeleton built from Three.js cylinders; animated via sinusoidal oscillators
 * driven by {bpm, energy, nextBeatTUnixMs} from audioStore.
 *
 * TODO(M4): Implement full oscillator-driven limb animation per .claude/04_dance_engine.md.
 * TODO(M4): Add onset accent keyframes.
 * TODO(M4): Apply config.dance.stick tuning params (hip_bounce_amp, arm_swing_amp, etc.).
 *
 * Current state (M0): creates a placeholder Group; tick() is a no-op stub.
 */
import * as THREE from "three";
import {
  registerScheduler,
  type DanceScheduler,
  type AudioState,
} from "@/dance/scheduler";
import { log } from "@/debug/logger";

// ---------------------------------------------------------------------------
// Joint definitions
// ---------------------------------------------------------------------------

const JOINT_NAMES = [
  "root",
  "torso",
  "head",
  "l_shoulder",
  "l_elbow",
  "l_hand",
  "r_shoulder",
  "r_elbow",
  "r_hand",
  "l_hip",
  "l_knee",
  "l_foot",
  "r_hip",
  "r_knee",
  "r_foot",
] as const;

type JointName = (typeof JOINT_NAMES)[number];

// Segment connections: [parent, child] — used to build cylinders.
const SEGMENTS: [JointName, JointName][] = [
  ["root", "torso"],
  ["torso", "head"],
  ["torso", "l_shoulder"],
  ["l_shoulder", "l_elbow"],
  ["l_elbow", "l_hand"],
  ["torso", "r_shoulder"],
  ["r_shoulder", "r_elbow"],
  ["r_elbow", "r_hand"],
  ["root", "l_hip"],
  ["l_hip", "l_knee"],
  ["l_knee", "l_foot"],
  ["root", "r_hip"],
  ["r_hip", "r_knee"],
  ["r_knee", "r_foot"],
];

// T-pose joint positions (local, Y-up).
const JOINT_POSITIONS: Record<JointName, THREE.Vector3> = {
  root: new THREE.Vector3(0, 0, 0),
  torso: new THREE.Vector3(0, 0.6, 0),
  head: new THREE.Vector3(0, 1.0, 0),
  l_shoulder: new THREE.Vector3(-0.3, 0.6, 0),
  l_elbow: new THREE.Vector3(-0.55, 0.3, 0),
  l_hand: new THREE.Vector3(-0.7, 0, 0),
  r_shoulder: new THREE.Vector3(0.3, 0.6, 0),
  r_elbow: new THREE.Vector3(0.55, 0.3, 0),
  r_hand: new THREE.Vector3(0.7, 0, 0),
  l_hip: new THREE.Vector3(-0.15, 0, 0),
  l_knee: new THREE.Vector3(-0.18, -0.45, 0),
  l_foot: new THREE.Vector3(-0.2, -0.9, 0),
  r_hip: new THREE.Vector3(0.15, 0, 0),
  r_knee: new THREE.Vector3(0.18, -0.45, 0),
  r_foot: new THREE.Vector3(0.2, -0.9, 0),
};

// ---------------------------------------------------------------------------
// Rig builder
// ---------------------------------------------------------------------------

function buildStickRig(): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  for (const [parentName, childName] of SEGMENTS) {
    const a = JOINT_POSITIONS[parentName];
    const b = JOINT_POSITIONS[childName];
    if (a === undefined || b === undefined) continue;

    const length = a.distanceTo(b);
    const geo = new THREE.CylinderGeometry(0.025, 0.025, length, 6);
    const mesh = new THREE.Mesh(geo, mat);

    // Position segment midpoint.
    mesh.position.lerpVectors(a, b, 0.5);
    mesh.lookAt(b);
    mesh.rotateX(Math.PI / 2);

    group.add(mesh);
  }

  return group;
}

// ---------------------------------------------------------------------------
// Scheduler implementation
// ---------------------------------------------------------------------------

class StickScheduler implements DanceScheduler {
  readonly id = "stick";

  private readonly rig: THREE.Group;
  private _charId = "stick";
  private _state: AudioState = {
    bpm: null,
    nextBeatTUnixMs: null,
    energy: 0,
    spectralCentroid: 0,
    isSpeech: false,
    onsetAtMs: null,
    genre: null,
    mood: null,
  };
  private elapsedMs = 0;

  constructor() {
    this.rig = buildStickRig();
    log.debug("dance.stick", "rig_created");
  }

  /** Expose the rig root so DanceStage can add it to the scene. */
  getRig(): THREE.Group {
    return this.rig;
  }

  setCharacter(charId: string): void {
    this._charId = charId;
    log.debug("dance.stick", "character_set", { charId });
  }

  updateState(state: AudioState): void {
    this._state = state;
  }

  tick(dtMs: number): void {
    this.elapsedMs += dtMs;

    // TODO(M4): Compute oscillator phases from bpm / nextBeatTUnixMs.
    // TODO(M4): Apply hip bounce (hip_bounce_amp), arm swing (arm_swing_amp).
    // TODO(M4): Damp amplitudes by idle_damp when isSpeech is true.
    // TODO(M4): Trigger accent on onsetAtMs change.

    // Placeholder: subtle Y rotation so *something* moves.
    const idleSwayHz = 0.5;
    const angle = Math.sin((this.elapsedMs / 1000) * idleSwayHz * Math.PI * 2) * 0.05;
    this.rig.rotation.y = angle;

    void this._charId; // used in M4
    void this._state;  // used in M4
  }

  dispose(): void {
    this.rig.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          for (const m of obj.material) m.dispose();
        } else {
          obj.material.dispose();
        }
      }
    });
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
