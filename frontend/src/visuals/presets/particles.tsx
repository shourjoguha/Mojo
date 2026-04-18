/**
 * Particles visual preset — v1.
 * Full implementation: TODO(M5) — InstancedMesh of ~2000 emissive geometries,
 * 32 FFT bands mapped to radial arcs, RMS drives scale/brightness, onset flash.
 * See .claude/05_visual_engine.md §v1 preset: particles.
 *
 * Current state (M0): renders a single rotating cube so the canvas is non-empty.
 */
import React, { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";

export function ParticlesPreset(): React.ReactElement {
  const meshRef = useRef<THREE.Mesh>(null);

  // TODO(M5): Replace with InstancedMesh driven by audioStore.melBands.
  // TODO(M5): Map 32 FFT bands to 32 radial arcs, pulse particle positions.
  // TODO(M5): Drive RMS → overall scale / emissive intensity.
  // TODO(M5): Onset → brief emissive flash (decay from config.visuals.presets.particles.onset_flash_decay_ms).
  // TODO(M5): isSpeech → opacity multiplier from config.visuals.presets.particles.speech_opacity_multiplier.
  // TODO(M5): Colors from config.visuals.presets.particles.palette.
  // TODO(M5): Degrade instance_count when FPS drops below config.visuals.presets.particles.perf.fps_min.

  useFrame((_state, dt) => {
    if (meshRef.current === null) return;
    meshRef.current.rotation.x += dt * 0.5;
    meshRef.current.rotation.y += dt * 0.8;
  });

  return (
    <mesh ref={meshRef}>
      <boxGeometry args={[0.5, 0.5, 0.5]} />
      <meshStandardMaterial color="#8B5CF6" emissive="#3B82F6" emissiveIntensity={0.4} />
    </mesh>
  );
}
