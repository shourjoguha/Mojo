# 00 — Routing Heuristics

Expanded guidance for picking the right doc set. See `CLAUDE.md` for the quick table.

## Principles

1. **Start narrow.** Read one doc, not three. If it doesn't cover the task, add a second. Never open all.
2. **Conventions are invariant.** `09_conventions.md` always loads — it is short.
3. **When unsure between two docs**, pick the one that describes the *code you will write*, not the code you will read. If editing Three.js preset code, `05_visual_engine.md` wins over `01_architecture.md` even if the change is "architectural."
4. **Cross-cutting changes load `01_architecture.md` + the specific doc.** E.g., adding a new WS event that carries audio state touches both `01` and `shared/schema/messages.md`.

## Example routings

| Task | Docs |
|------|------|
| "Add swing-dance style to scheduler" | `04_dance_engine.md`, `06_config_system.md` (to register style), `09_conventions.md` |
| "Backend is logging too loudly" | `07_debug_logging.md`, `06_config_system.md`, `09_conventions.md` |
| "Wire up Silero VAD in the worklet" | `02_audio_pipeline.md`, `03_ml_models.md`, `09_conventions.md` |
| "Port shell UI to Lovable" | `08_frontend_portability.md`, `09_conventions.md` |
| "New message type `genre_changed`" | `shared/schema/messages.md`, `01_architecture.md`, `09_conventions.md` |
| "Why is fullscreen broken" | `05_visual_engine.md`, `07_debug_logging.md` |

## Anti-patterns

- **Loading `01_architecture.md` "for context" on every task.** It is a top-level map. Only load it for new subsystems or boundary changes.
- **Loading multiple docs that describe different layers for a single-layer change.** A CSS tweak in the fullscreen button does not need `03_ml_models.md`.
- **Writing code before loading `09_conventions.md`.** Conventions ride shotgun on every change.

## When docs drift from code

If the doc contradicts the code and the code is correct, fix the doc in the same PR. If the code is wrong, fix the code. Never leave a known contradiction. Each `.claude/*.md` lists an "owner area" at the top — the relevant part of the tree — so finding the truth is straightforward.
