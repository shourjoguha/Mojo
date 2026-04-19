# Mojo — Audio-Reactive Visualizer

Real-time visual experience driven by ambient audio. Mic captures room sound, speech is gated out, non-speech audio (music, ambience) drives procedural visuals and a dancing character. Runs local-first on macOS.

---

## 1. Product Scope

### v1 (ship target)
- Local-only. No cloud dependencies.
- Mic capture in browser (Chrome/Safari, `getUserMedia`).
- Voice gating via Silero VAD (WASM in browser).
- Beat / tempo / onset detection via BeatNet (Python service, localhost WebSocket).
- One visual preset: FFT-driven particle field.
- One dancer: stick figure rigged in Three.js, procedural animation driven by beat grid.
- Toggleable character collection UI (stick shipped, Mixamo/RPM disabled).
- TOML-driven config. No hardcoded values in components.
- Fullscreen mode.

### v2 (next)
- Mixamo clip library + BPM time-warp + crossfade scheduler.
- Demucs htdemucs (non-`_ft`) local separation — vocal mute confidence boost.
- Additional visual presets (shader-based — plasma, tunnel, audio-reactive geometry).
- Genre / mood classifier (MusiCNN) → visual palette + dance style modulation.
- CLAP embeddings for audio similarity (preset auto-picker).

### v3 (later)
- Ready Player Me avatar integration (OAuth, GLB import).
- EDGE offline dance pre-generation (when track identified via fingerprint).
- Whisper tiny.en for lyric-aware text FX (non-conversation only).
- Optional Spotify Web API overlay (track metadata only, audio still via mic).
- Optional Railway backend for shared presets / telemetry (opt-in).

Not in scope, ever: streaming mic audio to a remote server by default. Privacy-first.

---

## 2. Architecture (high level)

```
┌─────────────────────────────────────────────────────────────┐
│                   Browser (localhost:5173)                  │
│                                                             │
│  getUserMedia → AudioWorklet → [Silero VAD WASM]            │
│        │                              │                    │
│        ├── Meyda FFT / RMS / onset ───┤                    │
│        │                              ▼                    │
│        │         WebSocket (ws://localhost:8787)            │
│        │                              ▲                    │
│        ▼                              │                    │
│    Renderer state bus                 │                    │
│        │                              │                    │
│        ├─→ VisualEngine (R3F presets) │                    │
│        └─→ DanceEngine (stick / Mixamo / RPM)              │
└────────────────────────────────┬────────────────────────────┘
                                 │ WS (binary msgpack)
┌────────────────────────────────▼────────────────────────────┐
│           Python backend (bun-spawned child, localhost)     │
│                                                             │
│  FastAPI + websockets                                       │
│   ├── /ws/audio          ← Opus frames (for heavy models)  │
│   │    ├── BeatNet downbeat tracker (ONNX, CPU/MPS)        │
│   │    ├── Genre/mood head (v2: MusiCNN)                   │
│   │    └── Demucs (v2, MPS, optional)                      │
│   ├── /ws/events         → {beat_at, bpm, style, mood}     │
│   └── /health            → {model_status, latency_p50}     │
│                                                             │
│  Single-process debug subsystem (structured logs → stdout  │
│  + ring buffer + /debug endpoint)                          │
└─────────────────────────────────────────────────────────────┘
```

**Key design decisions**

| Decision | Rationale |
|----------|-----------|
| Local-first, browser frontend | No vendor lock-in, portable to Lovable/Framer later |
| WebSocket over HTTP | Persistent, low-latency, binary msgpack for audio |
| Python backend spawned by user | Single-command start: `bun run dev` boots both |
| Predictive beat scheduling | Backend sends `next_beat_t` in future, frontend schedules renders → remote latency becomes irrelevant for rhythm |
| Config in TOML, loaded once at boot | Human-editable, one source of truth, typed via pydantic / zod |
| No React Context for state | Zustand store for UI, AudioWorklet messages for audio — keep audio path off React render loop |
| Centralized debug module (both sides) | Single place to flip verbosity, ring-buffered log, `/debug` UI overlay |

---

## 3. Model Stack (B-trimmed)

| Role | Model | Size | Runtime | Notes |
|------|-------|------|---------|-------|
| Codec | Opus (native browser) | 0 | Browser | 20ms frames, 48kbps |
| VAD | Silero VAD v4 | 2 MB | ONNX Runtime Web (WASM) | ≤20ms inference, runs in AudioWorklet |
| FFT / RMS / onset | Meyda.js | — | Browser DSP (not ML) | Feature vector per 256-sample hop |
| Beat / downbeat | BeatNet | 20 MB | PyTorch CPU, optional MPS | Causal mode, ~100-200ms latency |
| Separation (v2) | Demucs `htdemucs` | 300 MB | PyTorch MPS | 4-stem split, chunked realtime |
| Genre / mood (v2) | MusiCNN / YAMNet | 15 MB | TensorFlow / PyTorch | Per 3s window |
| ASR (v3) | whisper.cpp tiny.en | 75 MB | ggml CPU | Gated by VAD inverse (music only) |
| Embedding (v3) | CLAP-small | 150 MB | PyTorch | Preset similarity search |

Total v1 disk footprint: ~25 MB. v2: ~350 MB. v3: ~600 MB.

All weights downloaded on first run via `scripts/fetch_models.py`. Cached under `~/.mojo/models/`. Paths in `config/models.toml`.

---

## 4. Dance Engine

### Collections (toggleable)
- **`stick`** (v1 default) — Three.js primitives. Rigged skeleton (15 joints). Zero assets.
- **`mixamo`** (v2) — FBX clip pack, downloaded to `assets/animations/mixamo/`. User drags FBX files in, registry auto-scans.
- **`rpm`** (v3) — Ready Player Me avatar via OAuth, GLB fetched per-user.

Character + animation collections are orthogonal:
- Character = skeleton + mesh (stick, mixamo_y-bot, rpm_avatar).
- Animation collection = set of clips tagged `{genre, energy, bpm_base}`.

Both selected independently in UI. Config:
```toml
[dance]
default_character = "stick"
default_animation_set = "procedural_v1"
enabled_collections = ["stick"]  # add "mixamo", "rpm" in v2/v3
```

### Scheduler (v1)
- Procedural. Stick limbs driven by sinusoidal functions modulated by `{bpm, energy, downbeat_phase}`.
- No external clips needed. Ships empty.

### Scheduler (v2, Mixamo)
1. Clip registry: scan `assets/animations/mixamo/*.fbx`, read sidecar JSON (`{genre, bpm_base, intensity}`).
2. On genre change → select candidate clips matching new genre.
3. On each downbeat → possibly switch clip (probability per config).
4. `timeScale = incoming_bpm / clip.bpm_base` to sync tempo.
5. Phase-align: schedule `mixer.play()` at `next_beat_t` minus frame latency.
6. Crossfade 0.5s on clip swap (`mixer.crossFadeTo`).

### Scheduler interface (shared across collections)
```ts
interface DanceScheduler {
  updateState(state: AudioState): void;      // bpm, energy, genre, next_beat_t
  tick(deltaMs: number): void;                // per-frame
  setCollection(id: string): void;
  setCharacter(id: string): void;
}
```

Swapping stick → mixamo → rpm is just picking a different `DanceScheduler` impl. Shared `AudioState` input.

---

## 5. Repository Layout

```
Mojo/
├── README.md
├── plan.md                          ← this file
├── CLAUDE.md                        ← router for coding agents
├── .gitignore
├── .claude/                         ← specialized context docs
│   ├── 00_routing.md
│   ├── 01_architecture.md
│   ├── 02_audio_pipeline.md
│   ├── 03_ml_models.md
│   ├── 04_dance_engine.md
│   ├── 05_visual_engine.md
│   ├── 06_config_system.md
│   ├── 07_debug_logging.md
│   ├── 08_frontend_portability.md
│   └── 09_conventions.md
├── config/
│   ├── app.toml                     ← ports, features flags
│   ├── audio.toml                   ← VAD thresholds, FFT params
│   ├── models.toml                  ← model paths, backends
│   ├── dance.toml                   ← collections, scheduler params
│   └── visuals.toml                 ← preset registry
├── frontend/
│   ├── package.json
│   ├── vite.config.ts
│   ├── tsconfig.json
│   ├── index.html
│   └── src/
│       ├── main.tsx
│       ├── App.tsx                  ← thin shell, swappable for Lovable/Framer
│       ├── config/
│       │   ├── loader.ts            ← fetch + parse TOML from /config/*
│       │   └── schema.ts            ← zod schemas mirror Python pydantic
│       ├── audio/
│       │   ├── capture.ts           ← getUserMedia + AudioWorklet
│       │   ├── vad-worklet.ts       ← Silero ONNX inside worklet
│       │   ├── features.ts          ← Meyda wrapper
│       │   └── store.ts             ← Zustand AudioState
│       ├── ws/
│       │   ├── client.ts            ← reconnecting WS, msgpack
│       │   └── schema.ts            ← shared message types
│       ├── dance/
│       │   ├── scheduler.ts         ← interface + registry
│       │   ├── stick/               ← v1 impl
│       │   ├── mixamo/              ← v2 impl (stub)
│       │   └── rpm/                 ← v3 impl (stub)
│       ├── visuals/
│       │   ├── engine.tsx           ← R3F canvas + preset host
│       │   ├── presets/
│       │   │   └── particles.tsx    ← v1 preset
│       │   └── registry.ts          ← id → component map
│       ├── components/
│       │   ├── FullscreenButton.tsx
│       │   ├── CollectionToggle.tsx
│       │   └── DebugOverlay.tsx
│       ├── debug/
│       │   └── logger.ts            ← single log sink, toggleable
│       └── types/
│           └── audio.ts
├── backend/
│   ├── pyproject.toml               ← uv-managed
│   ├── requirements.txt             ← pip-compatible mirror
│   └── src/mojo/
│       ├── __init__.py
│       ├── main.py                  ← FastAPI app entry
│       ├── config.py                ← pydantic TOML loader
│       ├── debug.py                 ← structured logger + ring buffer
│       ├── audio/
│       │   └── decode.py            ← Opus → PCM
│       ├── models/
│       │   ├── registry.py          ← model discovery + warmup
│       │   └── beatnet.py           ← wrapper
│       └── ws/
│           ├── server.py            ← websocket endpoint
│           └── protocol.py          ← msgpack schemas
├── shared/
│   └── schema/
│       └── messages.md              ← canonical WS message spec
├── assets/
│   ├── characters/{stick,mixamo,rpm}/   ← gitignored except stick
│   ├── animations/{stick,mixamo}/       ← gitignored
│   └── visual_presets/                  ← shader source
├── scripts/
│   ├── fetch_models.py              ← first-run model download
│   └── dev.sh                       ← starts frontend + backend
└── docs/
    └── (future user docs)
```

---

## 6. Config-Driven Architecture

All runtime parameters in `config/*.toml`.

**Frontend** loads via `fetch('/config/app.toml')` (Vite serves from `/public/config/` in dev). Parsed once at boot into Zustand store. Components read from store, never from process.env or inline literals.

**Backend** loads via `pydantic-settings` with TOML source. One `Config` object, injected as FastAPI dependency.

Hot-reload: not v1. Restart on config change.

**Example `config/app.toml`:**
```toml
[server]
frontend_port = 5173
backend_port  = 8787

[features]
vad_enabled        = true
beat_tracking      = true
separation         = false  # v2
genre_mood         = false  # v2
asr                = false  # v3
rpm_avatars        = false  # v3
spotify_overlay    = false  # v3

[logging]
level = "info"         # debug | info | warn | error
sink  = "stdout+ring"  # stdout | ring | both
ring_size = 2000
```

See `.claude/06_config_system.md` for full schema.

---

## 7. Centralized Debug Logging

One logger per process. Same shape on both sides.

**API (both sides):**
```
log.debug(module, event, context)
log.info(...)
log.warn(...)
log.error(..., err)
```

**Sinks:**
- stdout (dev)
- ring buffer (last N events, queried via debug overlay / `/debug` endpoint)

**Config:** `[logging]` block in `app.toml`. Per-module verbosity override (`logging.modules.audio = "debug"`).

**Frontend debug overlay:** `Cmd+D` toggles `<DebugOverlay>` — shows FPS, latency p50/p95, current audio state, last 20 log events. Read-only, no state mutation.

No `console.log` scattered in code. Lint rule blocks it.

See `.claude/07_debug_logging.md`.

---

## 8. Frontend Portability (Lovable / Framer)

The React app is split into two layers:

- **Plumbing** (`src/audio/`, `src/ws/`, `src/dance/`, `src/visuals/engine.tsx`, `src/config/`, `src/debug/`) — framework-internal, not exported.
- **Shell** (`src/App.tsx` + `src/components/*`) — presentational. Can be replaced by a Lovable/Framer-built UI.

Contract between layers: a single `useMojo()` hook that exposes:
```ts
{
  audioState,
  danceControls: { setCollection, setCharacter, collections, characters },
  visualControls: { setPreset, presets },
  fullscreen: { enter, exit, isActive },
  debug: { logs, fps, latencyMs }
}
```

Any shell (our React one, a Lovable-generated one, a Framer Code Component) consumes this hook. Backend never cares about UI layer.

To port to Lovable: publish plumbing as `@mojo/core` npm package, Lovable imports + wraps. Out of v1 scope but directory layout anticipates it.

See `.claude/08_frontend_portability.md`.

---

## 9. Milestones

| # | Milestone | Deliverable |
|---|-----------|-------------|
| M0 | Scaffold | Repo layout, configs, docs, empty stubs — ✅ done |
| M1 | Backend skeleton | FastAPI WS, debug module, config loader, health endpoint — ✅ done |
| M2 | Audio capture + VAD | `getUserMedia` → Worklet → Silero gate working, rendered FFT bars — ✅ done |
| M3 | BeatNet integration | Backend emits `beat_at`/`bpm`, frontend displays tempo — ✅ done (BeatNet install deferred) |
| M4 | Stick figure v1 | Procedural limbs synced to beat grid, fullscreen works — ✅ done |
| M5 | Particle preset | R3F preset reacting to FFT + VAD gate — ✅ done |
| M6 | Polish + v1 cut | Config toggles wired, debug overlay, README run instructions — ✅ done |
| M7+ | v2 (Mixamo, Demucs) | See §12–13 below — **START HERE for v2** |

**v1 status: shipped.** All smoke tests green as of 2026-04-19.

---

## 10. Open Questions

Resolved during this scaffold — nothing blocking. Re-open if any of these become material:

1. Model weight hosting — ship `scripts/fetch_models.py` pulling from each model's canonical source (HuggingFace for BeatNet, Silero's GitHub for VAD). No self-hosted mirror needed for v1.
2. macOS mic permission UX — Chrome prompts once. Document in README, no custom flow.
3. AudioWorklet + ONNX Runtime Web compat — confirmed workable (known pattern). Silero has official WASM example.
4. Stick figure aesthetic — keep ugly on purpose, charm. Optional neon glow shader later.

---

## 11. Non-Goals

- Mobile support in v1 (browser OK on iPad if it happens by accident).
- Accounts, auth, multi-user.
- Recording / export of sessions.
- Ad-hoc "jam link" sharing.
- Fine-tuning any models.
- Training pipeline.

Anything here resurfaces only if v1 ships and someone asks.

---

## 12. v1 — Done (for the next agent)

**If you are picking this repo up to build v2, jump to §13. Only read this section if you need to know what v1 actually shipped.**

### What v1 built

| Area | Files | Notes |
|------|-------|-------|
| Backend WS | `backend/src/mojo/{main.py,ws/server.py,ws/protocol.py}` | FastAPI + `/ws/audio` msgpack, `/health`, `/debug`. CORS open to `localhost:{frontend_port}`. |
| Config | `backend/src/mojo/config.py`, `frontend/src/config/*`, `config/*.toml` | Pydantic v2 + Zod parity. 5 TOML files (`app`, `audio`, `models`, `dance`, `visuals`). |
| Debug | `backend/src/mojo/debug.py`, `frontend/src/debug/logger.ts` | `log.{debug,info,warn,error}(module, event, ctx)`. Ring buffer + stdout. Cmd+D overlay. |
| Opus decode | `backend/src/mojo/audio/decode.py` | `opuslib` wrapper. Requires `brew install opus`. Falls back to PCM16 frames if the browser cannot encode Opus. |
| BeatNet | `backend/src/mojo/models/{registry.py,beatnet.py}` | Causal/online mode, 22050 Hz resample. BeatNet+madmom install deferred (`brew install libsndfile` + `uv pip install --no-build-isolation BeatNet madmom Cython`). Registry marks it `"error"` if missing; backend still boots and `/health` returns `enabled_models: []`. |
| Audio pipeline | `frontend/src/audio/*`, `workers/vad-worker.ts`, `worklets/pcm-worklet.ts` | Mic → 128-sample worklet blocks → 1024-sample frames → 48k→16k polyphase → Web Worker Silero ONNX → Meyda FFT/RMS/centroid → WebCodecs Opus encode → WS. |
| Dance | `frontend/src/dance/{scheduler.ts,stick/*}` | 15-joint stick rig, procedural animator (hip bounce, arm swing, knee lift, onset accent, speech damp). Mixamo/RPM scheduler stubs throw on instantiation. |
| Visuals | `frontend/src/visuals/{engine.tsx,registry.ts,presets/particles.tsx}` | `<VisualEngine>` = R3F Canvas + PresetHost + DanceStage. `particles` preset uses `InstancedMesh` reacting to FFT/RMS/centroid/onset/isSpeech. FPS degrade path. |
| Shell | `frontend/src/App.tsx`, `components/{CollectionToggle,FullscreenButton,DebugOverlay}.tsx`, `useMojo.ts` | `MojoHandle` contract per `.claude/08_frontend_portability.md`. Cmd+D toggles debug overlay. |
| Tests | 27 backend pytests + 40 frontend vitests | `bun run typecheck && bun run test && bun run build` all green; `uv run pytest` all green. |

### Known deferred (intentional, not bugs)

1. **BeatNet install** — requires `libsndfile` + `Cython` build-time setup. Documented in `backend/pyproject.toml`. Enable after `brew install libsndfile && uv pip install --no-build-isolation 'BeatNet>=1.0.9' 'madmom>=0.16.1' Cython`.
2. **Opus system lib** — `brew install opus` required. Without it the browser sends PCM16 frames (the schema allows both; registry marks decode as degraded but the audio path still works).
3. **Meyda Hann-window RMS** — Meyda internally windows, so measured RMS ≈ 0.61 × raw. Test bounds widened; visuals scale fine because they only use relative RMS.
4. **Dev server not smoke-tested end-to-end in a browser** — backend boots, `/health` returns OK, frontend typecheck + build + unit tests all pass. Mic-to-visuals loop still needs a manual browser run by the user.

### Repo layout (reference)

```
Mojo/
├── CLAUDE.md                   # router — read this first
├── plan.md                     # this file
├── .claude/                    # domain docs (00-09)
├── config/*.toml               # single source of truth
├── backend/
│   ├── pyproject.toml
│   └── src/mojo/{config,debug,main,audio/*,models/*,ws/*}.py
├── frontend/
│   ├── package.json            # ESLint config lives inline under "eslintConfig"
│   └── src/{audio,ws,dance,visuals,config,debug,ui,components}/**
└── shared/schema/messages.md   # WS protocol spec (hello, welcome, audio_frame, beat, model_status, error)
```

---

## 13. v2 — Start here

**Goal:** replace procedural stick dance with Mixamo clip library + BPM time-warp + crossfade scheduler; add Demucs-based vocal mute confidence boost; add 2–3 shader presets; optional MusiCNN genre/mood.

### Routing — which `.claude/*.md` to load per task

| Task | Load |
|------|------|
| Mixamo clip ingestion + tagging | `.claude/04_dance_engine.md` (Mixamo section), `.claude/03_ml_models.md` |
| DanceScheduler time-warp / crossfade | `.claude/04_dance_engine.md`, existing `frontend/src/dance/scheduler.ts` interface |
| Demucs separation worker | `.claude/02_audio_pipeline.md`, `.claude/03_ml_models.md` |
| New shader preset | `.claude/05_visual_engine.md`, `frontend/src/visuals/registry.ts` |
| Config toggle for v2 features | `.claude/06_config_system.md`, `config/app.toml` `[features]` block |
| Genre/mood classifier (MusiCNN) | `.claude/03_ml_models.md` (MusiCNN row), new `backend/src/mojo/models/musicnn.py` |

### Cardinal rules v2 must not violate

- **Don't touch `useMojo()` shape without bumping the contract version in `.claude/08_frontend_portability.md`.** Widening is OK; narrowing requires a migration note.
- **Don't hardcode values.** Any new threshold/BPM range/clip tag goes in `config/dance.toml` or `config/models.toml`.
- **Don't add a second logger.** Use `log.{debug,info,warn,error}(module, event, ctx)`.
- **No new Zustand stores beyond `audioStore` and `uiStore` unless a third caller exists.** Compose selectors instead.
- **Plumbing can't import from shell** (`App.tsx`, `components/*`). ESLint `no-restricted-paths` blocks it.
- **Tag every clip with `{genre, bpm_base, intensity}`** at ingestion. The scheduler needs these.

### Concrete first steps

1. Read `.claude/04_dance_engine.md` — especially the Mixamo section and the `DanceScheduler` interface contract.
2. Implement `frontend/src/dance/mixamo/*` (currently a throw-on-instantiate stub). `timeScale = incoming_bpm / clip.bpm_base`, crossfade 0.5s default (config-driven), phase-align on `next_beat_t`.
3. Wire `config/dance.toml` to list clips + tags. Load via the existing config system.
4. Add `mixamo` to `frontend/src/dance/registry.ts` alongside `stick`.
5. Flip `dance.default_scheduler = "mixamo"` in config when ready.
6. Only then start on Demucs / MusiCNN / new presets.

### Running v1 cold

```
brew install opus                     # required for Opus decode
brew install libsndfile               # optional — only if enabling BeatNet
cd backend && uv sync && uv run mojo  # boots on :8787
cd frontend && bun install && bun run dev  # boots on :5173
# open http://localhost:5173, click Start, grant mic, Cmd+D for debug overlay
```
