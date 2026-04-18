/**
 * App — thin shell. Replaceable by a Lovable/Framer-built UI without touching plumbing.
 * Imports only useMojo() and shell components from src/components/*.
 * See .claude/08_frontend_portability.md.
 */
import React, { useEffect } from "react";
import { VisualEngine } from "@/visuals/engine";
import { FullscreenButton } from "@/components/FullscreenButton";
import { CollectionToggle } from "@/components/CollectionToggle";
import { DebugOverlay } from "@/components/DebugOverlay";
import { useMojo } from "@/useMojo";
import { useUiStore } from "@/ui/store";

export default function App(): React.ReactElement {
  const mojo = useMojo();
  const debugVisible = useUiStore((s) => s.debugOverlayVisible);
  const toggleDebug = useUiStore((s) => s.toggleDebugOverlay);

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

      {debugVisible && <DebugOverlay mojo={mojo} />}
    </div>
  );
}
