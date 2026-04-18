# 06 — Config System

Owner area: `config/`, `frontend/src/config/`, `backend/src/mojo/config.py`.

## Principles

1. **Every tunable is in TOML.** No literals in source for: ports, thresholds, paths, sizes, counts, feature flags, palettes, limits.
2. **One source of truth.** The `config/` directory. Frontend serves it statically (Vite `public/config/` symlink). Backend reads the same files directly from disk.
3. **Parsed once at boot.** Both sides. Frozen objects thereafter. No runtime mutation. Change config → restart.
4. **Schema-validated.** Pydantic (Python) + Zod (TS). Schemas mirror each other. Drift is a bug.
5. **No env vars leaking through the codebase.** The only env var honored is `MOJO_CONFIG_DIR` (defaults to `<repo>/config`). Everything else lives in TOML.

## Files

| File | Owner | Purpose |
|------|-------|---------|
| `app.toml` | both | server ports, feature flags, logging level |
| `audio.toml` | both | capture, VAD, feature extraction, transport |
| `models.toml` | backend | model list, weight paths, runtime backends |
| `dance.toml` | frontend | enabled collections, scheduler params, per-character tuning |
| `visuals.toml` | frontend | active preset, preset configs, palettes, fullscreen |

Frontend reads all five. Backend reads `app.toml`, `audio.toml`, `models.toml` (it ignores `dance.toml` and `visuals.toml`).

## Loaders

**Backend** (`backend/src/mojo/config.py`):
```python
from pydantic import BaseModel
import tomllib

class AppConfig(BaseModel): ...
class AudioConfig(BaseModel): ...
class ModelsConfig(BaseModel): ...

class Config(BaseModel):
    app: AppConfig
    audio: AudioConfig
    models: ModelsConfig

def load_config(config_dir: Path) -> Config: ...
```

Exposed as FastAPI dependency (`Depends(get_config)`). One `Config` instance per process, cached with `functools.lru_cache`.

**Frontend** (`frontend/src/config/loader.ts`):
```ts
import { z } from "zod";
// fetches /config/*.toml, parses with `@ltd/j-toml`, validates with zod
export async function loadConfig(): Promise<MojoConfig> { ... }
```

Called once at app bootstrap (before mounting React). Result stored in a module-level frozen object, imported where needed. Do not put config into React state.

## Schema parity

A failing test (backend) compares the keys of Python's `Config` schema vs TS's `MojoConfig` Zod schema (exported as JSON schema). Missing keys on either side fails the test. Keeps them in lockstep.

## Adding a config key

1. Edit the relevant `.toml` file.
2. Add to both Pydantic and Zod schemas.
3. Read in the consumer; do not reach through layers.
4. Remove the hardcoded value you are replacing.
5. Document in this file if non-obvious.

## What does NOT go in config

- Secrets (there are none in v1 anyway; when secrets exist, they live in `.env`).
- Things that vary per-request (like user-selected preset) — those live in `uiStore` and may be persisted to `localStorage` with a separate key.

## Hot reload

Not v1. Restart cost is seconds. Building a watcher is overengineering for a solo-user app.
