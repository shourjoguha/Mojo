/**
 * VisualEngine — root R3F Canvas component.
 * Renders <PresetHost> (background visual preset) + <DanceStage> (character rig)
 * sharing one canvas and one camera.
 *
 * Shell mounts this component wherever it wants; no shell code imported here.
 * See .claude/05_visual_engine.md and .claude/08_frontend_portability.md.
 */
import React, { Suspense } from "react";
import { Canvas } from "@react-three/fiber";
import { OrthographicCamera } from "@react-three/drei";
import { useUiStore } from "@/ui/store";
import { getPreset } from "@/visuals/registry";
import { log } from "@/debug/logger";

// ---------------------------------------------------------------------------
// PresetHost — mounts the active preset component by id
// ---------------------------------------------------------------------------

function PresetHost(): React.ReactElement | null {
  const activePreset = useUiStore((s) => s.activePreset);
  const preset = getPreset(activePreset);

  if (preset === undefined) {
    log.warn("visuals.engine", "unknown_preset", { activePreset });
    return null;
  }

  const { Component } = preset;
  return <Component />;
}

// ---------------------------------------------------------------------------
// DanceStage — mounts the active character rig
// TODO(M4): Instantiate the active DanceScheduler, add rig to scene,
//           drive tick() inside useFrame.
// ---------------------------------------------------------------------------

function DanceStage(): React.ReactElement | null {
  // TODO(M4): Use useUiStore(s => s.activeCharacter) + createScheduler(activeCollection).
  // TODO(M4): Add scheduler.getRig() to the scene.
  // TODO(M4): Call scheduler.tick(dt) inside useFrame.
  return null;
}

// ---------------------------------------------------------------------------
// VisualEngine — exported component
// ---------------------------------------------------------------------------

export function VisualEngine(): React.ReactElement {
  return (
    <Canvas
      style={{ width: "100%", height: "100%" }}
      gl={{ antialias: true }}
      dpr={[1, 2]}
    >
      {/* Orthographic camera: no perspective distortion in fullscreen. */}
      {/* TODO(M5): Allow presets to request perspective via PresetContext camera prop. */}
      <OrthographicCamera makeDefault position={[0, 0, 10]} zoom={200} />

      <ambientLight intensity={0.5} />
      <pointLight position={[5, 5, 5]} intensity={1} />

      <Suspense fallback={null}>
        <PresetHost />
        <DanceStage />
      </Suspense>
    </Canvas>
  );
}
