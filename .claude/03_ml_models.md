# 03 — ML Models

Owner area: `backend/src/mojo/models/`, `frontend/src/audio/vad-worklet.ts`, `scripts/fetch_models.py`.

## Stack (B-trimmed)

| Model | v | Role | Size | Runtime | Latency target |
|-------|---|------|------|---------|----------------|
| Silero VAD v4 | 1 | speech gate | 2 MB | onnxruntime-web (WASM) in AudioWorklet | <20ms per 512-sample window |
| BeatNet | 1 | tempo + downbeat | 20 MB | PyTorch, CPU or MPS | <200ms per 100ms chunk |
| Demucs `htdemucs` | 2 | source separation | 300 MB | PyTorch MPS | chunked, ~1s rolling |
| MusiCNN | 2 | genre + mood | 15 MB | TensorFlow (or PyTorch port) | per 3s window |
| whisper.cpp tiny.en | 3 | ASR | 75 MB | ggml CPU | per 5s window, gated by VAD |
| CLAP-small | 3 | embedding | 150 MB | PyTorch | per 10s window |

## Weight management

- All models downloaded on first run.
- `scripts/fetch_models.py` reads `config/models.toml`, downloads each enabled model to `~/.mojo/models/<name>/`.
- Paths then referenced in `models.toml` by key, backend resolves to absolute path.
- Do not check weights into git. `.gitignore` excludes `~/.mojo/models/` is outside repo anyway; also block `backend/weights/` for any dev-time copies.

## Loading

- One `ModelRegistry` on the backend. Loads enabled models on startup (`config.features.*`).
- Cold start OK (<5s for all v1 models). Warmup with a dummy tensor right after load to avoid first-request spike.
- Disabled models not imported (`importlib` guarded) — saves RAM.

## Adding a new model

1. Pick runtime — prefer ONNX if available, otherwise PyTorch.
2. Add entry to `config/models.toml`: `{name, version, hf_repo or url, enabled, backend: "cpu"|"mps"|"wasm"}`.
3. Add wrapper class in `backend/src/mojo/models/<name>.py` with interface:
   ```python
   class ModelWrapper:
       def __init__(self, config: ModelConfig): ...
       def warmup(self) -> None: ...
       def infer(self, pcm: np.ndarray) -> dict: ...
   ```
4. Register in `models/registry.py`.
5. Add fetch logic to `scripts/fetch_models.py`.
6. Add `config.features.<name>` flag.

Do not add a model without a visible product effect in v1/v2/v3. "Nice to have" is not a scope.

## Silero VAD in the browser

- `onnxruntime-web` WASM backend (no WebGPU in v1 — compat is flaky across browsers).
- Model file served from `/public/models/silero_vad.onnx`.
- Inside the worklet: instantiate ORT session once, reuse. Avoid SIMD-disabled paths; build ORT with SIMD + threads.
- Input: 512 samples at 16kHz (float32). Output: single probability.
- Keep the ORT session alive; tearing down per-frame is the #1 perf killer.

## BeatNet causal mode

- Use `online` / `streaming` inference.
- Outputs downbeat probabilities per frame; we post-process to nearest beat timestamp.
- Return `next_beat_t` as absolute unix ms, derived from last detected beat + `60000 / bpm`. Frontend schedules against its own clock (acceptable drift <20ms over 10s).
- Send `beat_at` events only on new beats (not every frame) — reduces WS chatter.

## MPS vs CPU

- Apple Silicon: MPS for Demucs and CLAP. BeatNet small enough for CPU. Silero stays CPU-WASM in browser.
- Intel/Linux dev: CPU-only path must work. Guard MPS with `torch.backends.mps.is_available()`, fall back to CPU automatically.
- Backend `config.models.backend_preference = ["mps", "cpu"]` controls default.

## Testing

- Unit: mock model outputs, test registry load/unload, test graceful fallback when weight missing.
- Integration: run a known 10s audio clip through BeatNet, assert BPM within ±2 BPM of ground truth.
- Skip on CI if weights not cached — CI should have a minimal fixture-based smoke test only.
