# 01 — Architecture

Owner area: whole repo. Top-level system map.

## Shape

Two processes, one host:

- **Frontend:** Browser (Chrome/Safari), Vite dev server on `:5173`. React + R3F.
- **Backend:** Python FastAPI + websockets on `:8787`. Spawned by `scripts/dev.sh` or manually.

Browser talks to backend over a single persistent WebSocket. Audio flows up (Opus-encoded, batched 100ms windows). Events flow down (msgpack-encoded).

## Data flow (one frame)

```
mic → AudioWorklet (48 kHz, mono)
      │
      ├── [Silero VAD]  → gate flag (speech? yes/no)
      ├── [Meyda DSP]   → {fft_bands[32], rms, spectral_centroid, onset?}
      │
      ├── → Zustand `audioStore`  ────→ VisualEngine (R3F)
      │                           ────→ DanceScheduler
      │
      └── [Opus encode, 100ms chunks, only non-speech]
           │
           ▼
         WebSocket ──▶ backend /ws/audio
                      │
                      ├── [BeatNet] → {bpm, next_beat_t, confidence}
                      └── (v2) [Demucs] → stem levels
                      │
                      ▼
         WebSocket ◀── backend /ws/events  (msgpack)
              │
              └── Zustand `audioStore`  ────→ DanceScheduler
                                        ────→ VisualEngine (subtle modulation)
```

## Boundaries

| Layer | Depends on |
|-------|------------|
| `src/components/*` (shell) | `useMojo()` hook only |
| `src/App.tsx` | `useMojo()`, components |
| `useMojo()` | `audio/store`, `dance/scheduler`, `visuals/engine`, `debug/logger` |
| `audio/*` | `ws/*`, `config/*`, `debug/*` |
| `dance/*` | `audio/store` (read), `config/*`, `debug/*` |
| `visuals/*` | `audio/store` (read), `config/*`, `debug/*` |
| `ws/*` | `config/*`, `debug/*` |
| `config/*` | none |
| `debug/*` | `config/*` |

Arrows go down only. `src/components/*` may never be imported by `src/audio`, `src/dance`, `src/visuals`, `src/ws`. Use `bun run lint` to enforce (eslint `import/no-restricted-paths`).

## State ownership

- **Audio state** (FFT, RMS, VAD flag, beat events): one Zustand store `audioStore`. Written by `audio/capture.ts` and the WS client. Read by consumers via selectors.
- **App state** (preset id, character id, fullscreen): another Zustand store `uiStore`.
- **Config**: frozen object returned by `config/loader.ts`. Not in React state. Imported where needed.
- **Backend state**: per-connection dict inside WS handler. No shared cross-connection state in v1.

## Why this shape

- AudioWorklet keeps mic processing off the main thread → no jank.
- Zustand over Context → no re-render storms on 60 Hz audio updates (selectors gate subscriptions).
- Predictive beat events (`next_beat_t` in the future) mean WS latency does not affect rhythm sync.
- Single WS, not multiple → one reconnect path, one backpressure story.
- Python backend spawned from `bun run dev` → one-command start, but each process is independently runnable.

## What not to add

- **Redux / Jotai / Valtio** — Zustand is enough.
- **tRPC / GraphQL** — one WS, msgpack, ~10 message types total.
- **State machine libs (XState)** — scheduler logic is small.
- **Service workers** — no offline story in v1.
- **A shared monorepo tool (nx, turbo)** — two subdirs, each self-contained.

If a need forces one of the above, document it in this file and the PR body.
