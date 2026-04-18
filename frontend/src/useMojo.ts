/**
 * useMojo() — single contract between plumbing and shell UI.
 * Shell (App.tsx, components/*) imports ONLY this hook and <VisualEngine />.
 * Plumbing (audio, dance, visuals, ws, config, debug) never imports from shell.
 *
 * See .claude/08_frontend_portability.md for the full MojoHandle contract.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useAudioStore } from "@/audio/store";
import { useUiStore } from "@/ui/store";
import { getAllPresets } from "@/visuals/registry";
import { log } from "@/debug/logger";
import type { LogEntry } from "@/debug/logger";
import type { WsStatus } from "@/ws/client";

// ---------------------------------------------------------------------------
// MojoHandle — public API surface for shell components
// ---------------------------------------------------------------------------

export interface MojoHandle {
  audio: {
    bpm: number | null;
    energy: number;
    isSpeech: boolean;
    onsetAtMs: number | null;
  };
  dance: {
    collections: Array<{ id: string; label: string; enabled: boolean }>;
    characters: Array<{ id: string; label: string; collectionId: string }>;
    activeCollection: string;
    activeCharacter: string;
    setCollection: (id: string) => void;
    setCharacter: (id: string) => void;
  };
  visuals: {
    presets: Array<{ id: string; label: string }>;
    active: string;
    setPreset: (id: string) => void;
  };
  fullscreen: {
    isActive: boolean;
    toggle: () => void;
  };
  debug: {
    fps: number;
    latencyMs: number;
    wsStatus: WsStatus;
    logs: LogEntry[];
  };
}

// ---------------------------------------------------------------------------
// Static data (v1 — collection/character list is config-driven in practice,
// but for the scaffold these are inlined; TODO(M4) wire from config + registry)
// ---------------------------------------------------------------------------

const V1_COLLECTIONS = [
  { id: "stick", label: "Stick Figure", enabled: true },
  { id: "mixamo", label: "Mixamo", enabled: false },
  { id: "rpm", label: "Ready Player Me", enabled: false },
];

const V1_CHARACTERS = [
  { id: "stick", label: "Stick", collectionId: "stick" },
];

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useMojo(): MojoHandle {
  // Audio state — use fine-grained selectors to avoid re-renders on every feature frame.
  const bpm = useAudioStore((s) => s.bpm);
  const energy = useAudioStore((s) => s.energy);
  const isSpeech = useAudioStore((s) => s.isSpeech);
  const onsetAtMs = useAudioStore((s) => s.onsetAtMs);

  // UI state
  const activePreset = useUiStore((s) => s.activePreset);
  const activeCollection = useUiStore((s) => s.activeCollection);
  const activeCharacter = useUiStore((s) => s.activeCharacter);
  const isFullscreen = useUiStore((s) => s.isFullscreen);
  const setActivePreset = useUiStore((s) => s.setActivePreset);
  const setActiveCollection = useUiStore((s) => s.setActiveCollection);
  const setActiveCharacter = useUiStore((s) => s.setActiveCharacter);
  const setIsFullscreen = useUiStore((s) => s.setIsFullscreen);

  // Fullscreen toggle
  const containerRef = useRef<Element | null>(null);
  const toggle = useCallback(() => {
    if (!document.fullscreenElement) {
      const el = containerRef.current ?? document.documentElement;
      el.requestFullscreen().catch((err) => {
        log.error("ui.fullscreen", "request_failed", err);
      });
    } else {
      document.exitFullscreen().catch((err) => {
        log.error("ui.fullscreen", "exit_failed", err);
      });
    }
  }, []);

  // Track fullscreen state changes.
  useEffect(() => {
    const handler = (): void => {
      setIsFullscreen(document.fullscreenElement !== null);
    };
    document.addEventListener("fullscreenchange", handler);
    return () => document.removeEventListener("fullscreenchange", handler);
  }, [setIsFullscreen]);

  // FPS tracking — simple frame counter.
  const [fps, setFps] = useState(0);
  const frameCountRef = useRef(0);
  const lastFpsUpdateRef = useRef(performance.now());

  useEffect(() => {
    let rafId: number;
    const tick = (): void => {
      frameCountRef.current++;
      const now = performance.now();
      const elapsed = now - lastFpsUpdateRef.current;
      if (elapsed >= 1000) {
        setFps(Math.round((frameCountRef.current * 1000) / elapsed));
        frameCountRef.current = 0;
        lastFpsUpdateRef.current = now;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Debug log ring — poll the ring buffer every second for overlay refresh.
  const [logs, setLogs] = useState<LogEntry[]>([]);
  useEffect(() => {
    const interval = setInterval(() => {
      setLogs(log.getEntries(20));
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const presets = getAllPresets().map((p) => ({ id: p.id, label: p.label }));

  return {
    audio: { bpm, energy, isSpeech, onsetAtMs },
    dance: {
      collections: V1_COLLECTIONS,
      characters: V1_CHARACTERS,
      activeCollection,
      activeCharacter,
      setCollection: setActiveCollection,
      setCharacter: setActiveCharacter,
    },
    visuals: {
      presets,
      active: activePreset,
      setPreset: setActivePreset,
    },
    fullscreen: {
      isActive: isFullscreen,
      toggle,
    },
    debug: {
      fps,
      latencyMs: 0, // TODO(M3): read RTT from ws/client
      wsStatus: "closed", // TODO(M3): read from wsClient.getStatus()
      logs,
    },
  };
}
