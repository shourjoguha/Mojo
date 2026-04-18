/**
 * FullscreenButton — shell component. Requests/exits fullscreen on the page.
 * Reads isActive + toggle from useMojo() handle.
 */
import React from "react";
import type { MojoHandle } from "@/useMojo";

interface Props {
  mojo: MojoHandle;
}

export function FullscreenButton({ mojo }: Props): React.ReactElement {
  const { isActive, toggle } = mojo.fullscreen;

  return (
    <button
      onClick={toggle}
      title={isActive ? "Exit fullscreen" : "Enter fullscreen"}
      style={{
        background: "rgba(255,255,255,0.1)",
        border: "1px solid rgba(255,255,255,0.2)",
        borderRadius: 6,
        color: "#fff",
        cursor: "pointer",
        fontSize: 18,
        padding: "6px 10px",
        lineHeight: 1,
      }}
    >
      {isActive ? "⊠" : "⊡"}
    </button>
  );
}
