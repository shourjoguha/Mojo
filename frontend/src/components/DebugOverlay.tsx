/**
 * DebugOverlay — read-only diagnostic panel. Toggled by Cmd+D.
 * Shows FPS, WS status, audio state snapshot, last 20 log events.
 * Must NOT mutate state or affect rendering beyond the overlay itself.
 * See .claude/07_debug_logging.md §Debug overlay.
 */
import React from "react";
import type { MojoHandle } from "@/useMojo";
import type { LogEntry } from "@/debug/logger";

interface Props {
  mojo: MojoHandle;
}

function levelColor(level: LogEntry["level"]): string {
  switch (level) {
    case "debug": return "#6B7280";
    case "info":  return "#60A5FA";
    case "warn":  return "#F59E0B";
    case "error": return "#EF4444";
  }
}

export function DebugOverlay({ mojo }: Props): React.ReactElement {
  const { fps, latencyMs, wsStatus, logs } = mojo.debug;
  const { bpm, energy, isSpeech } = mojo.audio;

  const panelStyle: React.CSSProperties = {
    position: "absolute",
    bottom: 16,
    left: 16,
    width: 340,
    maxHeight: "70vh",
    overflowY: "auto",
    background: "rgba(0,0,0,0.82)",
    border: "1px solid rgba(255,255,255,0.12)",
    borderRadius: 8,
    color: "#E5E7EB",
    fontFamily: "monospace",
    fontSize: 11,
    padding: 12,
    pointerEvents: "none", // overlay is read-only
    userSelect: "none",
  };

  const rowStyle: React.CSSProperties = {
    display: "flex",
    justifyContent: "space-between",
    marginBottom: 4,
  };

  return (
    <div style={panelStyle}>
      <div style={{ fontWeight: "bold", marginBottom: 8, color: "#A78BFA" }}>
        ⬡ Mojo Debug (Cmd+D to close)
      </div>

      <div style={rowStyle}>
        <span>FPS</span><span>{fps}</span>
      </div>
      <div style={rowStyle}>
        <span>WS</span>
        <span style={{ color: wsStatus === "open" ? "#34D399" : "#F87171" }}>
          {wsStatus}
        </span>
      </div>
      <div style={rowStyle}>
        <span>Latency</span><span>{latencyMs} ms</span>
      </div>

      <hr style={{ borderColor: "rgba(255,255,255,0.1)", margin: "8px 0" }} />

      <div style={rowStyle}>
        <span>BPM</span><span>{bpm ?? "—"}</span>
      </div>
      <div style={rowStyle}>
        <span>Energy</span><span>{energy.toFixed(3)}</span>
      </div>
      <div style={rowStyle}>
        <span>Speech</span>
        <span style={{ color: isSpeech ? "#F87171" : "#34D399" }}>
          {isSpeech ? "yes" : "no"}
        </span>
      </div>

      <hr style={{ borderColor: "rgba(255,255,255,0.1)", margin: "8px 0" }} />

      <div style={{ marginBottom: 4, color: "#9CA3AF" }}>Log (last 20)</div>
      {logs.map((entry, i) => (
        <div key={i} style={{ marginBottom: 2, display: "flex", gap: 6 }}>
          <span style={{ color: levelColor(entry.level), width: 36 }}>
            {entry.level.toUpperCase().slice(0, 4)}
          </span>
          <span style={{ color: "#9CA3AF" }}>{entry.module}</span>
          <span>{entry.event}</span>
        </div>
      ))}
      {logs.length === 0 && (
        <div style={{ color: "#4B5563" }}>No log events yet.</div>
      )}
    </div>
  );
}
