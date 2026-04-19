/**
 * Stick figure rig builder.
 * Creates 15 Object3D joints in a parent-child hierarchy plus cylinder segment meshes
 * and sphere joint markers. Call update() each frame after mutating joint transforms.
 *
 * See .claude/04_dance_engine.md §Stick figure (v1).
 */
import * as THREE from "three";

// ---------------------------------------------------------------------------
// Joint definitions
// ---------------------------------------------------------------------------

export const JOINT_NAMES = [
  "root",
  "pelvis",
  "torso",
  "neck",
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

export type JointName = (typeof JOINT_NAMES)[number];

// T-pose world positions (Y-up).
export const T_POSE: Record<JointName, THREE.Vector3> = {
  root:       new THREE.Vector3(0,     0,     0),
  pelvis:     new THREE.Vector3(0,     0.15,  0),
  torso:      new THREE.Vector3(0,     0.55,  0),
  neck:       new THREE.Vector3(0,     0.78,  0),
  head:       new THREE.Vector3(0,     0.98,  0),
  l_shoulder: new THREE.Vector3(-0.28, 0.65,  0),
  l_elbow:    new THREE.Vector3(-0.52, 0.38,  0),
  l_hand:     new THREE.Vector3(-0.68, 0.1,   0),
  r_shoulder: new THREE.Vector3( 0.28, 0.65,  0),
  r_elbow:    new THREE.Vector3( 0.52, 0.38,  0),
  r_hand:     new THREE.Vector3( 0.68, 0.1,   0),
  l_hip:      new THREE.Vector3(-0.14, 0.05,  0),
  l_knee:     new THREE.Vector3(-0.17, -0.4,  0),
  l_foot:     new THREE.Vector3(-0.19, -0.85, 0),
  r_hip:      new THREE.Vector3( 0.14, 0.05,  0),
  r_knee:     new THREE.Vector3( 0.17, -0.4,  0),
  r_foot:     new THREE.Vector3( 0.19, -0.85, 0),
};

// Parent-child hierarchy connections (used for segment meshes).
export const SEGMENTS: [JointName, JointName][] = [
  ["root",       "pelvis"],
  ["pelvis",     "torso"],
  ["torso",      "neck"],
  ["neck",       "head"],
  ["torso",      "l_shoulder"],
  ["l_shoulder", "l_elbow"],
  ["l_elbow",    "l_hand"],
  ["torso",      "r_shoulder"],
  ["r_shoulder", "r_elbow"],
  ["r_elbow",    "r_hand"],
  ["pelvis",     "l_hip"],
  ["l_hip",      "l_knee"],
  ["l_knee",     "l_foot"],
  ["pelvis",     "r_hip"],
  ["r_hip",      "r_knee"],
  ["r_knee",     "r_foot"],
];

// ---------------------------------------------------------------------------
// Rig shape
// ---------------------------------------------------------------------------

export interface StickRig {
  /** Scene root — add to scene via <primitive object={rig.root} />. */
  root: THREE.Object3D;
  /** Joint pivot objects — mutate .position / .rotation to pose the rig. */
  joints: Record<JointName, THREE.Object3D>;
  /**
   * Re-orient and re-scale segment cylinders to span current joint world positions.
   * Call once per frame after all joint transforms have been applied.
   */
  update(): void;
  /** Dispose all geometries and materials. */
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------

const _tmpA = new THREE.Vector3();
const _tmpB = new THREE.Vector3();
const _tmpDir = new THREE.Vector3();
const _tmpMid = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);

export function createStickRig(color: number): StickRig {
  const mat = new THREE.MeshBasicMaterial({ color });
  const jointMat = new THREE.MeshBasicMaterial({ color });

  // Build joint Object3D hierarchy.
  const joints = {} as Record<JointName, THREE.Object3D>;
  for (const name of JOINT_NAMES) {
    const obj = new THREE.Object3D();
    obj.name = name;
    const pos = T_POSE[name];
    obj.position.copy(pos);
    joints[name] = obj;
  }

  // Build parent-child scene graph (flat in world space, parented to root).
  // We keep all joints as children of root and drive world positions directly.
  const root = joints["root"];

  // Sphere markers at each joint.
  const sphereGeo = new THREE.SphereGeometry(0.045, 6, 4);
  const spheres: THREE.Mesh[] = [];
  for (const name of JOINT_NAMES) {
    const sphere = new THREE.Mesh(sphereGeo, jointMat);
    sphere.name = `${name}_sphere`;
    joints[name].add(sphere);
    spheres.push(sphere);
    root.add(joints[name]);
  }

  // Segment meshes — one cylinder per segment.
  const segmentMeshes: Array<{ mesh: THREE.Mesh; parentName: JointName; childName: JointName }> = [];
  for (const [parentName, childName] of SEGMENTS) {
    const geo = new THREE.CylinderGeometry(0.03, 0.03, 1, 6);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `seg_${parentName}_${childName}`;
    root.add(mesh);
    segmentMeshes.push({ mesh, parentName, childName });
  }

  function update(): void {
    // Update each segment to span parent-joint world position to child-joint world position.
    for (const { mesh, parentName, childName } of segmentMeshes) {
      joints[parentName].getWorldPosition(_tmpA);
      joints[childName].getWorldPosition(_tmpB);

      const length = _tmpA.distanceTo(_tmpB);
      if (length < 0.001) continue;

      // Position at midpoint.
      _tmpMid.addVectors(_tmpA, _tmpB).multiplyScalar(0.5);
      mesh.position.copy(_tmpMid);

      // Align cylinder Y-axis toward child.
      _tmpDir.subVectors(_tmpB, _tmpA).normalize();
      _tmpQuat.setFromUnitVectors(_up, _tmpDir);
      mesh.quaternion.copy(_tmpQuat);

      // Scale Y to match length.
      mesh.scale.set(1, length, 1);
    }
  }

  function dispose(): void {
    sphereGeo.dispose();
    for (const { mesh } of segmentMeshes) {
      mesh.geometry.dispose();
    }
    mat.dispose();
    jointMat.dispose();
  }

  return { root, joints, update, dispose };
}
