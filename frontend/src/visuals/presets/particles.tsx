/**
 * Particles visual preset — v1.
 * InstancedMesh of ~2000 spheres mapped to 32 FFT radial arcs.
 * RMS drives scale, spectralCentroid drives color, onsetAtMs triggers a flash.
 * isSpeech reduces opacity. FPS-adaptive instance count.
 *
 * See .claude/05_visual_engine.md §v1 preset: particles.
 */
import React, { useRef, useMemo, useEffect } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useAudioStore } from "@/audio/store";
import { getConfig } from "@/config/loader";
import { log } from "@/debug/logger";

// ---------------------------------------------------------------------------
// Constants loaded once from config
// ---------------------------------------------------------------------------

function getParticleCfg() {
  const cfg = getConfig();
  return cfg.visuals.visuals.presets.particles;
}

// ---------------------------------------------------------------------------
// Preallocated scratch — must not be created inside useFrame
// ---------------------------------------------------------------------------

const _matrix = new THREE.Matrix4();
const _position = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _quaternion = new THREE.Quaternion();
const _color = new THREE.Color();
const _colorA = new THREE.Color();
const _colorB = new THREE.Color();

// ---------------------------------------------------------------------------
// Arc layout precompute
// ---------------------------------------------------------------------------

interface ArcLayout {
  /** Angle of the arc centre in radians. */
  angle: number;
  /** Per-particle angular offset along the arc (within ±0.08 rad). */
  offsets: Float32Array;
  /** Base radii per particle (with small random jitter). */
  baseRadii: Float32Array;
}

function buildArcLayouts(instanceCount: number, arcCount: number): ArcLayout[] {
  const perArc = Math.floor(instanceCount / arcCount);
  const layouts: ArcLayout[] = [];
  for (let i = 0; i < arcCount; i++) {
    const angle = (TWO_PI * i) / arcCount;
    const offsets = new Float32Array(perArc);
    const baseRadii = new Float32Array(perArc);
    for (let j = 0; j < perArc; j++) {
      // Spread particles along a ±0.1-rad arc with small random jitter
      offsets[j] = ((j / perArc) - 0.5) * 0.2 + (seededRand(i * 1000 + j) - 0.5) * 0.04;
      baseRadii[j] = 1.0 + seededRand(i * 2000 + j) * 0.12;
    }
    layouts.push({ angle, offsets, baseRadii });
  }
  return layouts;
}

// Deterministic pseudo-random (Mulberry32).
function seededRand(seed: number): number {
  let t = (seed + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const TWO_PI = Math.PI * 2;
const ARC_COUNT = 32;
const FFT_SCALE = 1.0; // arc radius scale for fft contribution

// ---------------------------------------------------------------------------
// FPS tracker
// ---------------------------------------------------------------------------

class FpsTracker {
  private frameTimes: number[] = [];
  private windowMs = 2000;

  record(now: number): void {
    this.frameTimes.push(now);
    // Purge frames older than windowMs
    const cutoff = now - this.windowMs;
    let i = 0;
    while (i < this.frameTimes.length && (this.frameTimes[i] ?? 0) < cutoff) i++;
    if (i > 0) this.frameTimes.splice(0, i);
  }

  fps(): number {
    if (this.frameTimes.length < 2) return 60;
    const span = (this.frameTimes[this.frameTimes.length - 1] ?? 0) - (this.frameTimes[0] ?? 0);
    return span > 0 ? ((this.frameTimes.length - 1) * 1000) / span : 60;
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function ParticlesPreset(): React.ReactElement | null {
  const pcfg = getParticleCfg();
  const normalInstanceCount = pcfg.instance_count;
  const degradedCount = pcfg.perf.degraded_instance_count;
  const fpsMin = pcfg.perf.fps_min;
  const onsetFlashDecayMs = pcfg.onset_flash_decay_ms;
  const speechOpacity = pcfg.speech_opacity_multiplier;

  // Parse palette colors once.
  const palette = useMemo(
    () => pcfg.palette.map((hex) => new THREE.Color(hex)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Instance count (may degrade).
  const instanceCountRef = useRef(normalInstanceCount);
  const degradedRef = useRef(false);
  const fpsTracker = useMemo(() => new FpsTracker(), []);

  // Build arc layouts keyed by instance count.
  const arcLayouts = useMemo(
    () => buildArcLayouts(normalInstanceCount, ARC_COUNT),
    [normalInstanceCount],
  );

  // InstancedMesh ref.
  const meshRef = useRef<THREE.InstancedMesh>(null);

  // Material (transparent for speech dimming).
  const material = useMemo(
    () => new THREE.MeshBasicMaterial({ transparent: true, opacity: 1 }),
    [],
  );

  useEffect(() => () => material.dispose(), [material]);

  // Last onset tracking for flash.
  const lastOnsetRef = useRef<number | null>(null);
  const msSinceOnsetRef = useRef(Infinity);

  // Zustand selectors — fine-grained to avoid re-renders.
  const fftBands = useAudioStore((s) => s.fftBands);
  const rms = useAudioStore((s) => s.rms);
  const spectralCentroid = useAudioStore((s) => s.spectralCentroid);
  const onsetAtMs = useAudioStore((s) => s.onsetAtMs);
  const isSpeech = useAudioStore((s) => s.isSpeech);

  useFrame((_state, dtSec) => {
    const mesh = meshRef.current;
    if (mesh === null) return;

    const dtMs = dtSec * 1000;
    const nowMs = performance.now();

    // --- FPS tracking + degradation ------------------------------------------
    fpsTracker.record(nowMs);
    const currentFps = fpsTracker.fps();
    if (!degradedRef.current && currentFps < fpsMin) {
      degradedRef.current = true;
      instanceCountRef.current = degradedCount;
      mesh.count = degradedCount;
      log.warn("visuals.perf", "degraded", { fps: Math.round(currentFps) });
    }

    const activeCount = instanceCountRef.current;
    const perArc = Math.floor(activeCount / ARC_COUNT);

    // --- Onset flash ----------------------------------------------------------
    if (onsetAtMs !== null && onsetAtMs !== lastOnsetRef.current) {
      lastOnsetRef.current = onsetAtMs;
      msSinceOnsetRef.current = 0;
    }
    msSinceOnsetRef.current += dtMs;
    const flashFactor =
      msSinceOnsetRef.current < onsetFlashDecayMs
        ? Math.exp(-msSinceOnsetRef.current / onsetFlashDecayMs)
        : 0;

    // --- Speech opacity -------------------------------------------------------
    material.opacity = isSpeech ? speechOpacity : 1.0;

    // --- Spectral centroid → color blend index --------------------------------
    // spectralCentroid is in Hz; normalize to [0,1] assuming max ~8000 Hz.
    const centroidNorm = Math.max(0, Math.min(1, spectralCentroid / 8000));
    const paletteLen = palette.length;
    const palettePos = centroidNorm * (paletteLen - 1);
    const paletteIdxA = Math.floor(palettePos) % paletteLen;
    const paletteIdxB = Math.min(paletteIdxA + 1, paletteLen - 1);
    const paletteFrac = palettePos - Math.floor(palettePos);

    _colorA.copy(palette[paletteIdxA] ?? palette[0] ?? _colorA);
    _colorB.copy(palette[paletteIdxB] ?? palette[paletteLen - 1] ?? _colorA);
    _colorA.lerp(_colorB, paletteFrac);

    // With onset flash, lerp toward white.
    if (flashFactor > 0.01) {
      _color.set(1, 1, 1).lerp(_colorA, 1 - flashFactor * 0.6);
    } else {
      _color.copy(_colorA);
    }

    mesh.setColorAt(0, _color); // prime the buffer — we'll overwrite per-instance

    // --- Per-instance updates ------------------------------------------------
    const baseScale = 0.5 + rms * 2.0;

    let instanceIdx = 0;
    for (let arc = 0; arc < ARC_COUNT && instanceIdx < activeCount; arc++) {
      const layout = arcLayouts[arc];
      if (layout === undefined) continue;

      // FFT band energy for this arc.
      const fftVal = arc < fftBands.length ? (fftBands[arc] ?? 0) : 0;
      const arcRadius = (layout.baseRadii[0] ?? 1.0) + fftVal * FFT_SCALE;

      for (let p = 0; p < perArc && instanceIdx < activeCount; p++, instanceIdx++) {
        const angleOffset = layout.offsets[p] ?? 0;
        const totalAngle = layout.angle + angleOffset;
        const particleRadius = arcRadius + (layout.baseRadii[p] ?? 1.0) * 0.05;

        _position.set(
          Math.cos(totalAngle) * particleRadius,
          Math.sin(totalAngle) * particleRadius,
          0,
        );

        const s = baseScale * (0.8 + fftVal * 0.4);
        _scale.set(s, s, s);
        _quaternion.identity();
        _matrix.compose(_position, _quaternion, _scale);

        mesh.setMatrixAt(instanceIdx, _matrix);
        mesh.setColorAt(instanceIdx, _color);
      }
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor !== null) {
      mesh.instanceColor.needsUpdate = true;
    }
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, normalInstanceCount]}
      frustumCulled={false}
    >
      <sphereGeometry args={[0.04, 4, 3]} />
      <primitive object={material} attach="material" />
    </instancedMesh>
  );
}
