# Mojo — Coding Agent Router

Real-time audio-reactive visualizer. Mic → voice gate → visuals + dancing character. Local-first macOS, browser frontend, Python backend.

**Full product scope:** [`plan.md`](plan.md)

---

## How to use this file

You are a coding agent. Do **not** load every doc in `.claude/` — that wastes context. Use the routing table below to pick the 1–3 docs relevant to the task, plus `.claude/09_conventions.md` always.

**Always load:**
- This file (you already have it).
- [`.claude/09_conventions.md`](.claude/09_conventions.md) — code style, commits, file size limits, lint rules.

**Conditionally load** (match task to domain):

| If the task touches… | Load |
|----------------------|------|
| System shape, boundaries, data flow, new subsystem | [`.claude/01_architecture.md`](.claude/01_architecture.md) |
| Mic capture, AudioWorklet, VAD, Meyda features, Opus encode | [`.claude/02_audio_pipeline.md`](.claude/02_audio_pipeline.md) |
| Model selection, weights, inference, BeatNet/Silero/Demucs, Python model code | [`.claude/03_ml_models.md`](.claude/03_ml_models.md) |
| Dancer, character switching, animation scheduler, Mixamo/RPM/stick, Three.js rig | [`.claude/04_dance_engine.md`](.claude/04_dance_engine.md) |
| Visuals, shaders, R3F scene, particle preset, preset registry | [`.claude/05_visual_engine.md`](.claude/05_visual_engine.md) |
| Config TOML, schema, loader, new config key | [`.claude/06_config_system.md`](.claude/06_config_system.md) |
| Logging, debug overlay, error handling, telemetry | [`.claude/07_debug_logging.md`](.claude/07_debug_logging.md) |
| Swapping shell UI, Lovable/Framer port, `useMojo()` hook contract | [`.claude/08_frontend_portability.md`](.claude/08_frontend_portability.md) |
| WebSocket protocol, message shape, adding a new event | [`shared/schema/messages.md`](shared/schema/messages.md) |

**Also useful:**
- [`.claude/00_routing.md`](.claude/00_routing.md) — deeper routing heuristics, examples, anti-patterns.

---

## Cardinal rules (apply to every change)

1. **Config-driven.** No magic numbers, ports, thresholds, or paths in source. Add to `config/*.toml`, read via loader.
2. **No new abstraction without a second caller.** Three copies first, then extract. Not before.
3. **No new service / file / module unless usage demands it.** "Cleaner separation" is not a reason. A second call site is.
4. **Central debug only.** No `console.log`, no `print`, no `logging.getLogger(__name__)`. Use `debug/logger.ts` or `mojo.debug`. Lint/pre-commit will block.
5. **Single logger, single config, single audio store, single dance scheduler registry.** Do not duplicate.
6. **Immutability at boundaries.** Treat config and audio state as read-only snapshots passed down. Do not mutate in components.
7. **Frontend shell is swappable.** Nothing in `src/audio/`, `src/ws/`, `src/dance/`, `src/visuals/engine.tsx`, `src/config/`, `src/debug/` may import from `src/App.tsx` or `src/components/*`. Dependency points up only.
8. **v1 scope is sacred.** See `plan.md §1`. Features outside v1 stay stubs. No drive-by v2 work.

---

## Before you code

Ask yourself:

- Which doc did I load, and is this the right one?
- Am I adding a value — is it in `config/*.toml`?
- Am I logging — am I using the central logger?
- Am I creating a file — does an existing file fit?
- Am I adding an abstraction — is there a second caller yet?

If any answer is "no" and you proceed anyway, note it in the commit body so a reviewer can flag it.

---

## Repo entry points

- **Start dev:** `bun run dev` (spawns frontend on 5173 + backend on 8787)
- **Backend only:** `cd backend && uv run mojo`
- **Frontend only:** `cd frontend && bun run dev`
- **Fetch model weights:** `python scripts/fetch_models.py`
- **Lint:** `bun run lint` (frontend), `uv run ruff check` (backend)
- **Typecheck:** `bun run typecheck`, `uv run mypy src/`

---

## Planning vs. implementation

- Planning / design / architectural decisions — use Opus.
- Implementation / config files / straightforward code changes — use Sonnet.

The router design lets you load the minimum context for either mode.
