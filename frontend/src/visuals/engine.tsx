/**
 * VisualEngine — root R3F Canvas component.
 * Renders <PresetHost> (background visual preset) + <DanceStage> (character rig)
 * sharing one canvas and one camera.
 *
 * Shell mounts this component wherever it wants; no shell code imported here.
 * See .claude/05_visual_engine.md and .claude/08_frontend_portability.md.
 */
import React, { Suspense, useRef, useEffect, useCallback } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrthographicCamera } from "@react-three/drei";
import { useUiStore } from "@/ui/store";
import { useAudioStore } from "@/audio/store";
import { getPreset } from "@/visuals/registry";
import { createScheduler } from "@/dance/scheduler";
import { getConfig } from "@/config/loader";
import { log } from "@/debug/logger";
import type { DanceScheduler } from "@/dance/scheduler";
// Import stick to ensure auto-registration runs.
import "@/dance/stick/index";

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
// DanceStage inner — runs inside Canvas so useFrame is available
// ---------------------------------------------------------------------------

interface DanceStageInnerProps {
  scheduler: DanceScheduler | null;
}

function DanceStageInner({ scheduler }: DanceStageInnerProps): React.ReactElement | null {
  // Subscribe to audio store to feed the scheduler.
  const audioState = useAudioStore();

  useEffect(() => {
    if (scheduler !== null) {
      scheduler.updateState(audioState);
    }
  });

  useFrame((_state, dtSec) => {
    if (scheduler !== null) {
      scheduler.tick(dtSec * 1000);
    }
  });

  if (scheduler === null) return null;

  // StickScheduler exposes getRig() — access it via the scheduler interface.
  // We cast to access the non-interface method (only stick has it in v1).
  const rigRoot = (scheduler as unknown as { getRig?: () => import("three").Object3D }).getRig?.();
  if (rigRoot === undefined) return null;

  return <primitive object={rigRoot} />;
}

// ---------------------------------------------------------------------------
// DanceStage — manages scheduler lifecycle outside canvas
// ---------------------------------------------------------------------------

function DanceStage(): React.ReactElement | null {
  const activeCollection = useUiStore((s) => s.activeCollection);
  const activeCharacter = useUiStore((s) => s.activeCharacter);
  const schedulerRef = useRef<DanceScheduler | null>(null);
  const prevCollectionRef = useRef<string | null>(null);

  // Create / swap scheduler when collection changes.
  if (prevCollectionRef.current !== activeCollection) {
    if (schedulerRef.current !== null) {
      schedulerRef.current.dispose();
    }
    try {
      schedulerRef.current = createScheduler(activeCollection);
      schedulerRef.current.setCharacter(activeCharacter);
      log.info("dance.scheduler", "collection_activated", { collection: activeCollection });
    } catch (err) {
      log.error("dance.scheduler", "activation_failed", err, { collection: activeCollection });
      schedulerRef.current = null;
    }
    prevCollectionRef.current = activeCollection;
  }

  // Update character on the existing scheduler when it changes.
  useEffect(() => {
    if (schedulerRef.current !== null) {
      schedulerRef.current.setCharacter(activeCharacter);
    }
  }, [activeCharacter]);

  // Dispose on unmount.
  useEffect(() => {
    return () => {
      schedulerRef.current?.dispose();
    };
  }, []);

  return <DanceStageInner scheduler={schedulerRef.current} />;
}

// ---------------------------------------------------------------------------
// VisualEngine — exported component
// ---------------------------------------------------------------------------

export function VisualEngine(): React.ReactElement {
  const containerRef = useRef<HTMLDivElement>(null);
  const cfg = getConfig();
  const cursorIdleMs = cfg.visuals.visuals.fullscreen.cursor_idle_hide_ms;

  // Cursor idle hide
  const cursorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideCursor = useCallback(() => {
    if (containerRef.current !== null) {
      containerRef.current.style.cursor = "none";
    }
  }, []);

  const showCursor = useCallback(() => {
    if (containerRef.current !== null) {
      containerRef.current.style.cursor = "";
    }
    if (cursorTimerRef.current !== null) clearTimeout(cursorTimerRef.current);
    cursorTimerRef.current = setTimeout(hideCursor, cursorIdleMs);
  }, [hideCursor, cursorIdleMs]);

  useEffect(() => {
    const el = containerRef.current;
    if (el === null) return;
    el.addEventListener("mousemove", showCursor);
    // Start the idle timer immediately
    cursorTimerRef.current = setTimeout(hideCursor, cursorIdleMs);
    return () => {
      el.removeEventListener("mousemove", showCursor);
      if (cursorTimerRef.current !== null) clearTimeout(cursorTimerRef.current);
    };
  }, [showCursor, hideCursor, cursorIdleMs]);

  return (
    <div
      ref={containerRef}
      id="mojo-canvas-container"
      style={{ width: "100%", height: "100%" }}
    >
      <Canvas
        style={{ width: "100%", height: "100%" }}
        gl={{ antialias: true }}
        dpr={[1, 2]}
      >
        {/* Orthographic camera: no perspective distortion in fullscreen. */}
        <OrthographicCamera makeDefault position={[0, 0, 10]} zoom={200} />

        <ambientLight intensity={0.4} />

        <Suspense fallback={null}>
          <PresetHost />
          <DanceStage />
        </Suspense>
      </Canvas>
    </div>
  );
}
