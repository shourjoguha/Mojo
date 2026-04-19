/**
 * App — thin shell. Replaceable by a Lovable/Framer-built UI without touching plumbing.
 * Imports only useMojo(), shell components, and the StartButton.
 * See .claude/08_frontend_portability.md.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { VisualEngine } from "@/visuals/engine";
import { FullscreenButton } from "@/components/FullscreenButton";
import { CollectionToggle } from "@/components/CollectionToggle";
import { DebugOverlay } from "@/components/DebugOverlay";
import { useMojo } from "@/useMojo";
import { useUiStore } from "@/ui/store";
import { startCapture } from "@/audio/capture";
import { log } from "@/debug/logger";
import type { MojoConfig } from "@/config/schema";
import type { WsClient } from "@/ws/client";
import type { CaptureHandle } from "@/audio/capture";

interface Props {
  config: MojoConfig;
  wsClient: WsClient;
}

export default function App({ config, wsClient }: Props): React.ReactElement {
  const mojo = useMojo();
  const debugVisible = useUiStore((s) => s.debugOverlayVisible);
  const toggleDebug = useUiStore((s) => s.toggleDebugOverlay);

  // Capture lifecycle.
  const captureHandleRef = useRef<CaptureHandle | null>(null);
  const [captureStarted, setCaptureStarted] = useState(false);

  // Cmd+D (macOS) / Ctrl+D (others) toggles the debug overlay.
  useEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      if (e.key === "d" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        toggleDebug();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [toggleDebug]);

  // Tear down capture on unmount.
  useEffect(() => {
    return () => {
      captureHandleRef.current?.stop();
    };
  }, []);

  const handleStart = useCallback((): void => {
    if (captureStarted) return;
    setCaptureStarted(true);
    startCapture(config.audio, wsClient)
      .then((h) => {
        captureHandleRef.current = h;
        log.info("app", "capture_started");
      })
      .catch((err: unknown) => {
        setCaptureStarted(false);
        log.error("app", "capture_start_failed", err);
      });
  }, [captureStarted, config.audio, wsClient]);

  return (
    <div
      style={{
        width: "100vw",
        height: "100vh",
        position: "relative",
        background: "#000",
        overflow: "hidden",
      }}
    >
      {/* 3D canvas — fills the container */}
      <VisualEngine />

      {/* Shell UI — layered on top of the canvas */}
      <div
        style={{
          position: "absolute",
          top: 16,
          right: 16,
          display: "flex",
          gap: 8,
          alignItems: "center",
        }}
      >
        <CollectionToggle mojo={mojo} />
        <FullscreenButton mojo={mojo} />
      </div>

      {/* Start button — shown until capture is active */}
      {!captureStarted && (
        <button
          onClick={handleStart}
          title="Start audio capture (grants mic permission)"
          style={{
            position: "absolute",
            bottom: 32,
            left: "50%",
            transform: "translateX(-50%)",
            background: "rgba(255,255,255,0.15)",
            border: "1px solid rgba(255,255,255,0.3)",
            borderRadius: 8,
            color: "#fff",
            cursor: "pointer",
            fontSize: 16,
            padding: "10px 24px",
            letterSpacing: "0.05em",
          }}
        >
          Start
        </button>
      )}

      {debugVisible && <DebugOverlay mojo={mojo} />}
    </div>
  );
}
