# 08 — Frontend Portability

Owner area: `frontend/src/App.tsx`, `frontend/src/components/`, the `useMojo()` hook.

## Goal

Make it cheap to swap the shell UI for a Lovable- or Framer-built one without touching audio, WS, dance, visuals, or config code.

## Layering

```
                 SHELL  (replaceable)
                 ──────────────────────
                 src/App.tsx
                 src/components/*
                 ──────────────────────
                        │ uses only
                        ▼
                 useMojo()  ← single contract
                        │
                        ▼
                 PLUMBING  (stable)
                 ──────────────────────
                 src/audio/*
                 src/ws/*
                 src/dance/*
                 src/visuals/engine.tsx + registry.ts
                 src/config/*
                 src/debug/*
```

- Shell imports **only** `useMojo()` and the `<VisualEngine />` component (which is its own mount point).
- Plumbing must not import from `App.tsx` or `components/*`. Enforced by ESLint `no-restricted-paths`.

## `useMojo()` contract

```ts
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
    wsStatus: "connecting" | "open" | "closed";
    logs: Array<LogEntry>;
  };
}

export function useMojo(): MojoHandle;
```

This is the only API surface between shells and plumbing. Expanding it is allowed; narrowing requires a version bump and a migration note in this doc.

## Rendering the canvas

The 3D canvas is owned by the plumbing. Export it as `<VisualEngine />`. Shell mounts it wherever it wants:

```tsx
import { VisualEngine, useMojo } from "@mojo/core"; // (future package)

export default function App() {
  const mojo = useMojo();
  return (
    <Layout>
      <VisualEngine />              {/* fills parent */}
      <Controls mojo={mojo} />      {/* shell-owned UI on top */}
    </Layout>
  );
}
```

In v1 the shell lives in the same repo (`frontend/src/App.tsx`). Import path is relative. When/if we extract `@mojo/core`, only the import path changes.

## Lovable / Framer wiring path (future)

1. Extract `src/audio|ws|dance|visuals|config|debug` + `useMojo` into an npm package `@mojo/core`.
2. Publish (even to a local file: path works during dev).
3. Lovable project imports the package, uses the hook and component.
4. Shell UI there, plumbing here.

Out of v1 scope, but:
- No global state beyond the two Zustand stores — trivial to re-initialize in another host.
- No React Context providers required at the root — `useMojo` handles its own lifecycle.
- No `window` globals, no DOM coupling outside the canvas mount.

## Framer-specific notes

Framer Code Components support React + hooks. The `VisualEngine` component works as a code component provided WebGL is allowed (it is). The shell UI built in Framer reads the hook.

## Lovable-specific notes

Lovable outputs a React codebase. Treat its generated shell as the replacement for `App.tsx + components/`, keep everything else.

## What this doc is NOT

- A commitment to v1 extraction. We keep a single repo until we actually port.
- A style guide. See `09_conventions.md`.
