# 02 — Audio Pipeline

Owner area: `frontend/src/audio/`, `frontend/src/ws/client.ts`, `backend/src/mojo/audio/`.

## Stages

```
getUserMedia → AudioContext → AudioWorkletNode
                                     │
                                     ├── Silero VAD (ONNX WASM)
                                     ├── Meyda analyser (FFT, RMS, centroid, onset)
                                     └── Opus encoder (only non-speech frames)
                                            │
                                            ▼
                                      WS binary frame
```

## Capture

- `navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })`
- Echo/NS/AGC off — we want the raw room. Browser defaults are tuned for calls and mangle music.
- Sample rate pinned to 48000.
- Request exactly once on user click (permission prompt). Cache the stream.

## AudioWorklet

One processor, `mojo-audio-processor.js`. Inside it:

1. Buffer incoming 128-sample blocks into 512-sample windows (≈10.7ms).
2. Run Silero VAD on 512-sample windows. Silero expects 16kHz — downsample via polyphase in the worklet. Cache ONNX session across calls.
3. Compute FFT (1024-point, Hann) over the latest 1024 samples. Mel-band-pool down to 32 bands. Emit FFT + RMS + centroid + onset flag.
4. On every 4800-sample boundary (100ms), emit an Opus-encoded packet. Use `libopus` compiled to WASM (or `@mediapipe/audio` if it stays small).
5. `port.postMessage` to the main thread with `{ type: 'features', ... }` — avoid transferring big buffers; post only derived numbers.

Main thread receives, writes to `audioStore`. React subscribers read via selectors.

**Do not** run ONNX on the main thread. VAD must live inside the worklet or a dedicated worker that the worklet forwards to.

## Voice gating behaviour

- VAD flag smoothed with a 200ms hangover (voice detected → stay muted for 200ms after last speech frame) to avoid flicker on consonants.
- Gated action: do **not** send the Opus frame to backend (saves bandwidth + privacy). Visuals still get FFT/RMS (you can keep reacting to the speech waveform if you want — decided by `config.audio.visuals_react_during_speech`).
- Default: visuals freeze during speech. Dancer idles. Speech ≠ music.

## Backend-bound audio

Only non-speech 100ms Opus frames hit the WS. Backend:

1. Decodes Opus → PCM 48k mono.
2. Buffers a rolling 4s window for BeatNet. BeatNet expects 22050 Hz usually — resample once.
3. On each new 100ms chunk, run BeatNet in "online" / causal mode. Emit `{bpm, confidence, next_beat_t_unix_ms}` when a new beat is predicted.

`next_beat_t` is in the future (BeatNet looks ~1 beat ahead in causal mode). Frontend schedules dance keyframes on that absolute timestamp.

## Config keys

From `config/audio.toml`:
```toml
[capture]
sample_rate = 48000
echo_cancellation = false
noise_suppression = false
auto_gain_control = false

[vad]
model = "silero_v4"
threshold = 0.5
hangover_ms = 200

[features]
fft_size = 1024
mel_bands = 32
window = "hann"

[features.onset]
enabled = true
method = "spectral_flux"
threshold = 1.5

[transport]
opus_bitrate_kbps = 48
chunk_ms = 100

[behavior]
visuals_react_during_speech = false
```

## Error modes

- **Mic permission denied** → `debug.error("audio.capture", "permission_denied")`, show banner, fullscreen button disabled.
- **VAD model load failed** → fall back to "never gate" and log warn. Visuals still work.
- **WS disconnected** → BeatNet stops feeding data; scheduler uses last-known BPM for up to 10s, then decays to idle.

## Testing

No realtime tests in v1. Playwright has no good mic emulation. Instead:
- Unit: feature vector math in isolation (`features.test.ts`).
- Integration: a fixture `.wav` fed through an Offline AudioContext produces a known feature sequence.
- Manual: mic test page at `/dev/audio-debug` with scrolling spectrum + VAD indicator.
