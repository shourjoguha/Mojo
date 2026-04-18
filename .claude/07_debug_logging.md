# 07 — Debug & Logging

Owner area: `frontend/src/debug/`, `backend/src/mojo/debug.py`.

## One logger per process

Frontend exposes `log` from `src/debug/logger.ts`. Backend exposes `log` from `mojo.debug`.

```
log.debug(module, event, ctx?)
log.info(module, event, ctx?)
log.warn(module, event, ctx?)
log.error(module, event, err, ctx?)
```

- `module` — stable snake-case string, e.g. `"audio.capture"`, `"dance.scheduler"`. Listed in `config/app.toml` under `[logging.modules]` for per-module level overrides.
- `event` — snake-case verb-ish string, e.g. `"mic_permission_granted"`.
- `ctx` — small plain object. No circular refs, no huge buffers.

## Sinks

Both sides support:
- `stdout` — terminal (dev).
- `ring` — fixed-size in-memory ring buffer (exposed for `/debug` endpoint and frontend overlay).
- `both` — default.

Sink + level configured in `config/app.toml` `[logging]`.

## Banned in normal code

- `console.log`, `console.warn`, `console.error` (frontend). ESLint rule `no-console` set to `error`.
- `print()`, `logging.getLogger(__name__)` (backend). Ruff rule + pre-commit check.

One escape hatch: `// eslint-disable-next-line no-console` with a comment explaining why. Should be rare.

## Debug overlay (frontend)

Component `DebugOverlay`. Toggled by `Cmd+D` (or `Ctrl+D`). Shows:
- FPS, GPU memory (if available via WebGL ext).
- WS status + last RTT.
- `audioStore` snapshot (bpm, energy, vad flag).
- Last 20 log events from the ring buffer.

Read-only. Must not mutate state or alter rendering aside from the overlay itself. Hidden by default in production builds but can be force-enabled via `config.app.debug_overlay = "available" | "forced" | "off"`.

## `/debug` endpoint (backend)

`GET http://localhost:8787/debug` returns JSON:
```json
{
  "version": "0.1.0",
  "uptime_s": 123,
  "models": { "beatnet": "loaded", "demucs": "disabled" },
  "ws_connections": 1,
  "last_events": [ ... ring buffer ... ],
  "latency": { "p50_ms": 28, "p95_ms": 62 }
}
```

Used by dev overlay and for ad-hoc curl. Not auth-gated in v1 (localhost only).

## Error handling rules

- Catch at the edge, not in the middle. Audio capture, WS client, model inference boundaries each catch + log + recover (fallback path documented in the relevant `.md`).
- Rethrows allowed only if a caller up the stack will render a user-visible banner. Otherwise catch and log.
- `log.error` always attaches the original `Error` (not just `err.message`). Stack traces matter.

## Telemetry

None in v1. Local app. If added later, opt-in via config flag and anonymous.
