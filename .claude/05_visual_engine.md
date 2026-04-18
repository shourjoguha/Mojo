# 05 — Visual Engine

Owner area: `frontend/src/visuals/`.

## Shape

Single R3F `<Canvas>` mounted by `visuals/engine.tsx`. Inside, a `<PresetHost />` picks and mounts the active preset component. Presets are plain R3F components that read from `audioStore` via selectors and update meshes per frame (`useFrame`).

```
<VisualEngine>
  <Canvas>
    <PresetHost presetId={ui.presetId}>
      <ParticlesPreset />      ← v1
      <PlasmaPreset />         ← v2
      <TunnelPreset />         ← v2
    </PresetHost>
    <DanceStage>               ← rendered above presets, same canvas
      <ActiveCharacterRig />
    </DanceStage>
  </Canvas>
</VisualEngine>
```

Dancer and background preset share one canvas, one camera. Preset draws behind (low z), dancer draws in front. A configurable post-processing pass (`EffectComposer` with bloom) can wrap both.

## v1 preset: particles

- `THREE.InstancedMesh` of ~2000 small emissive geometries.
- Per-frame:
  - 32 FFT bands mapped to 32 radial arcs; particles assigned to an arc, position pulsed by band energy.
  - RMS drives overall scale / brightness.
  - Onset triggers a brief emissive flash (decay 150ms).
  - VAD (`isSpeech`) → opacity multiplier drops to 0.3.
- Colors from palette in `config.visuals.presets.particles.palette`.
- No bloom in v1 (perf + additional dep). Add in v2.

## Preset registry

```ts
interface VisualPreset {
  id: string;
  label: string;
  Component: React.FC;        // reads audioStore internally
  defaultConfig?: object;     // merged with config.visuals.presets[id]
}
```

`visuals/registry.ts` exports a map `id → VisualPreset`. Adding a preset = one file + one registry entry. No switch statements scattered.

## Performance budget

- 60 FPS on M1 MacBook Air integrated GPU with 2500 instances, no post-processing.
- 30 FPS minimum; below that, `PresetHost` reduces instance count automatically (down to 500). Log degradation via `debug.warn("visuals.perf", "degraded", {fps})`.
- Avoid allocations in `useFrame`. Preallocate vectors/matrices once.

## Camera

Orthographic by default (`OrthographicCamera`). Dancer placed at origin, camera pulled back. Orthographic because "looks good fullscreen" without the perspective distortion issues. Presets that need perspective can switch via `<PresetContext camera="perspective" />`.

## Fullscreen

- `FullscreenButton` component calls `element.requestFullscreen()` on the canvas container.
- On fullscreen change, window resize fires → R3F re-renders at native resolution.
- Cursor hidden after 2s idle (CSS, not JS).
- Esc to exit, tracked via `fullscreenchange` event.

## Shaders

Custom shaders live in `frontend/src/visuals/presets/<id>/shaders/*.glsl`. Vite plugin `vite-plugin-glsl` handles import. Shaders can be reloaded without page refresh via HMR.

Do not ship minified / obfuscated GLSL — keep readable. Comment the audio-reactive uniforms (`uEnergy`, `uOnset`, `uBeatPhase`).

## Non-goals

- Three.js post-processing pipeline in v1.
- Ray-tracing, WebGPU (not mature enough in Safari for v1).
- Lottie / raster animation presets. WebGL only.
- Preset marketplace / user uploads.
