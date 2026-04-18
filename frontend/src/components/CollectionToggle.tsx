/**
 * CollectionToggle — shell component. Lists dance collections; disabled ones show a tooltip.
 * Enabled collections come from config.dance.enabled_collections via useMojo().
 */
import React from "react";
import type { MojoHandle } from "@/useMojo";

interface Props {
  mojo: MojoHandle;
}

export function CollectionToggle({ mojo }: Props): React.ReactElement {
  const { collections, activeCollection, setCollection } = mojo.dance;

  return (
    <div style={{ display: "flex", gap: 6 }}>
      {collections.map((col) => (
        <button
          key={col.id}
          disabled={!col.enabled}
          onClick={() => {
            if (col.enabled) setCollection(col.id);
          }}
          title={
            col.enabled
              ? `Switch to ${col.label}`
              : `${col.label} — not available in v1`
          }
          style={{
            background:
              activeCollection === col.id
                ? "rgba(139,92,246,0.6)"
                : "rgba(255,255,255,0.08)",
            border: `1px solid ${activeCollection === col.id ? "#8B5CF6" : "rgba(255,255,255,0.15)"}`,
            borderRadius: 6,
            color: col.enabled ? "#fff" : "rgba(255,255,255,0.35)",
            cursor: col.enabled ? "pointer" : "not-allowed",
            fontSize: 12,
            padding: "5px 10px",
          }}
        >
          {col.label}
        </button>
      ))}
    </div>
  );
}
