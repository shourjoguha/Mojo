# frontend/public/

Vite serves this directory as the static root `/` in both dev and prod.

## config/

Create a symlink so the browser can fetch `/config/*.toml` at runtime:

```bash
cd frontend/public && ln -s ../../config config
```

Alternatively, in dev, Vite's `server.fs.allow` already grants access to `../config/`
so you can serve via a Vite middleware plugin if you prefer not to symlink.

## models/

Place model weights here after running `python scripts/fetch_models.py`:

- `models/silero_vad.onnx` — loaded by the AudioWorklet in M2
