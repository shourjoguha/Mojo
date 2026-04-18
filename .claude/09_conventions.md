# 09 — Conventions

Always load this file.

## Code style

### TypeScript / React
- Strict mode on. `noImplicitAny`, `strictNullChecks`, `noUncheckedIndexedAccess` all enabled.
- No default exports except for React components (route targets).
- Functional components only. No class components.
- Hooks: follow React rules. Custom hooks prefix `use*`.
- Zustand stores in `*/store.ts`. Use selectors: `useAudioStore(s => s.bpm)` — not the whole store.
- No `any`. Use `unknown` and narrow.
- Prefer `type` over `interface` except for public API shapes (`useMojo`, `DanceScheduler`, etc.) where `interface` signals extensibility.
- Immutability: treat all state as read-only. Produce new objects, never mutate.

### Python
- Python 3.11. Pinned.
- `ruff` for lint + format. Config in `pyproject.toml`.
- `mypy` strict. No `Any` without `# type: ignore[reason]` comment.
- Pydantic v2 for all data shapes crossing boundaries (config, WS messages).
- `from __future__ import annotations` at the top of every file.
- No `print()`. Use `mojo.debug.log`.

## File organization

- 200–400 lines typical. 800 hard cap.
- One primary export per file. Utilities stay private unless re-exported explicitly.
- Directory structure reflects domain, not layer type. `audio/capture.ts` not `lib/audio.ts`.
- Shared types near their owner. Pull out to `types/` only when 3+ modules share them.

## Naming

- `camelCase` for TS functions/vars, `PascalCase` for components/types/classes.
- `snake_case` for Python.
- Filenames: `kebab-case.ts` for TS/TSX utilities (`vad-worklet.ts`); `PascalCase.tsx` for React components (`DebugOverlay.tsx`). Python files always `snake_case.py`.
- Config keys in TOML: `snake_case`.

## Commits

Conventional commits:
```
feat(audio): add silero vad to worklet
fix(dance): stop mixer on collection swap
chore(config): bump fft_size default to 1024
docs(claude): clarify routing heuristics
```

Scopes: `audio`, `dance`, `visuals`, `config`, `debug`, `ws`, `models`, `backend`, `frontend`, `claude`, `deps`, `scripts`.

No co-author lines.

## PRs / changes

- One logical change per commit. Squash before merge.
- If a change spans two `.claude/` domains, note both in the commit body.
- Update docs in the same commit as the code change. Drift is forbidden.

## Testing

v1 test budget is modest — we are solo-user, local-only. But the rules:
- Public module surfaces (exports of `audio`, `dance`, `visuals`, `config`, `debug`) have unit tests.
- Protocol schemas (WS messages, config schemas) have parity tests.
- No flaky tests committed. Quarantine or delete.
- No snapshot tests for shaders / visuals — too brittle.

## Adding dependencies

- Justify in the PR description: what it replaces, what it saves.
- Prefer stdlib + existing deps over new.
- Size-check frontend additions (`bundlephobia`). Anything >100 KB gzipped needs a strong reason.
- For Python, prefer wheels on PyPI. Avoid git-install deps.

## Don'ts

- No `console.log`, no `print`.
- No hardcoded values (ports, thresholds, paths, counts).
- No new abstractions without a second caller.
- No cross-layer imports (shell ↔ plumbing; see `08_frontend_portability.md`).
- No "util" dumping grounds. Find a home or leave inline.
- No commented-out code. Delete. Git remembers.
- No `TODO` without an owner + date. Use GitHub issues.
