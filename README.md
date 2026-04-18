# Mojo

Real-time audio-reactive visualizer. Your mic captures ambient sound, speech is gated out, and non-speech audio (music, ambience) drives procedural visuals and a dancing stick figure. Runs entirely on your machine — no cloud, no accounts.

---

## Status

Alpha. v1 scope: mic capture, Silero VAD speech gate, BeatNet tempo detection, FFT particle field, procedural stick figure synced to beat. See [`plan.md`](plan.md) for the full roadmap.

---

## Prerequisites

- macOS (Apple Silicon or Intel)
- [Bun](https://bun.sh) ≥ 1.1 (`curl -fsSL https://bun.sh/install | bash`)
- [uv](https://github.com/astral-sh/uv) ≥ 0.4 (`curl -LsSf https://astral.sh/uv/install.sh | sh`)
- Python 3.11 (managed by uv — no manual install needed if you use `uv run`)
- Chrome or Safari (for `getUserMedia` + AudioWorklet)

---

## Quick Start

```bash
# Clone and start everything in one shot
git clone <repo-url> mojo && cd mojo
bash scripts/dev.sh
```

This script checks for Bun and uv, installs dependencies on first run, fetches model weights, then starts:
- Frontend at `http://localhost:5173`
- Backend WebSocket at `ws://localhost:8787`

Open `http://localhost:5173` in Chrome or Safari and allow mic access when prompted.

### Separate processes

```bash
# Backend only
cd backend && uv run mojo

# Frontend only
cd frontend && bun run dev
```

### Fetch model weights manually

```bash
python scripts/fetch_models.py
```

Weights download to `~/.mojo/models/` on first run. Subsequent runs are no-ops if sizes match.

---

## Repo Map

| Path | Purpose |
|------|---------|
| [`plan.md`](plan.md) | Full product scope, architecture, milestones |
| [`CLAUDE.md`](CLAUDE.md) | Coding agent router — read this before touching code |
| [`.claude/`](.claude/) | Specialized context docs (architecture, audio, models, etc.) |
| [`config/`](config/) | All runtime parameters as TOML files |
| [`frontend/`](frontend/) | Bun + Vite + React + R3F browser app |
| [`backend/`](backend/) | FastAPI + WebSocket Python service |
| [`shared/schema/messages.md`](shared/schema/messages.md) | Canonical WebSocket protocol spec |
| [`scripts/`](scripts/) | `dev.sh` (start), `fetch_models.py` (weights) |
| [`assets/`](assets/) | Character meshes and animation clips |
| [`docs/`](docs/) | Future user documentation |

---

## Configuration

All runtime parameters live in `config/*.toml`. No hardcoded values in source.

| File | Controls |
|------|---------|
| `config/app.toml` | Ports, feature flags, logging |
| `config/audio.toml` | VAD thresholds, FFT parameters |
| `config/models.toml` | Model paths, backends, download URLs |
| `config/dance.toml` | Character collections, scheduler parameters |
| `config/visuals.toml` | Preset registry |

Full schema documentation: [`.claude/06_config_system.md`](.claude/06_config_system.md)

Hot-reload is not supported in v1. Restart both processes after config changes.

---

## Model Weights

Weights are not bundled in the repo. On first run, `scripts/fetch_models.py` reads `config/models.toml` and downloads each enabled model to `~/.mojo/models/<name>/`.

v1 footprint is ~25 MB (BeatNet + Silero VAD). The script is idempotent — re-running it only downloads missing or size-mismatched files.

Sources: HuggingFace Hub for BeatNet, Silero's GitHub releases for VAD WASM.

---

## Troubleshooting

**Mic permission denied in Chrome**
Go to `chrome://settings/content/microphone` and allow `localhost`. Then reload. Chrome prompts once per origin; if you dismissed it, you need to reset manually.

**Mic permission denied in Safari**
Safari → Settings → Websites → Microphone → set `localhost` to Allow.

**Port already in use (5173 or 8787)**
Another process is using the port. Find it: `lsof -i :8787`. Kill it or change the port in `config/app.toml` and restart.

**Backend fails to start: Python version mismatch**
uv manages the interpreter automatically, but `python scripts/fetch_models.py` uses your system Python. Install Python 3.11 via `uv python install 3.11` and invoke with `uv run --python 3.11 scripts/fetch_models.py`.

**No beat events appearing**
BeatNet needs ~3 seconds of audio to stabilize. Make sure speech gate is not suppressing all audio (check the VAD indicator in the debug overlay — `Cmd+D`).

---

## Development

**Model selection convention (per this project):**
- Planning, architecture, design decisions → Opus
- Implementation, config changes, straightforward code → Sonnet

See [`CLAUDE.md`](CLAUDE.md) for the full coding agent routing guide and [`plan.md §9`](plan.md) for milestones.

**Lint and typecheck:**
```bash
bun run lint          # ESLint (frontend)
bun run typecheck     # tsc --noEmit (frontend)
uv run ruff check     # ruff (backend)
uv run mypy src/      # mypy strict (backend)
```
