# WebSocket Protocol — Canonical Message Spec

**Transport:** Single persistent WebSocket at `ws://localhost:8787/ws/audio`
**Encoding:** Binary [msgpack](https://msgpack.org). Every message is a msgpack-encoded map with a top-level `type` string key and a `payload` map.

```
{ "type": "<message_type>", "payload": { ... } }
```

Both sides must ignore unknown keys inside `payload` to allow forward-compatible extensions.

---

## Envelope

```typescript
type Envelope<T> = {
  type: string;
  payload: T;
};
```

All message definitions below describe the `payload` shape.

---

## Client → Server

### `hello`

Sent immediately after the WebSocket connection is established. Must be the first message from the client.

```typescript
type HelloPayload = {
  client_version: string; // semver, e.g. "1.0.0"
  sample_rate: number;    // integer Hz, must be 48000 in v1
};
```

**Example:**
```json
{ "type": "hello", "payload": { "client_version": "1.0.0", "sample_rate": 48000 } }
```

---

### `audio_frame`

Sent every 100 ms when `is_speech` is `false`. Speech frames (VAD-gated) are dropped client-side and never sent. The backend should not receive frames during active speech.

```typescript
type AudioFramePayload = {
  ts_unix_ms: number;  // integer, Unix epoch milliseconds at capture start
  opus_bytes: Uint8Array; // Opus-encoded mono audio, 48 kHz, ~100 ms window
  is_speech: boolean;  // always false in v1 (speech frames are not sent); reserved for future diagnostic use
};
```

**Notes:**
- Frame duration target: 100 ms (4800 samples at 48 kHz before encoding).
- `opus_bytes` is raw Opus bitstream, not OGG-wrapped.
- The backend should tolerate occasional gaps (VAD suppression, tab unfocus).

---

## Server → Client

### `welcome`

Sent immediately after receiving a valid `hello`. Signals the backend is ready.

```typescript
type WelcomePayload = {
  server_version: string;       // semver
  enabled_models: string[];     // e.g. ["beatnet"], or ["beatnet", "demucs"] in v2
};
```

**Example:**
```json
{ "type": "welcome", "payload": { "server_version": "1.0.0", "enabled_models": ["beatnet"] } }
```

---

### `beat`

Emitted only on a detected beat event. Not sent on every frame. The `at_unix_ms` field is set slightly in the **future** (predictive scheduling) so the frontend can schedule animations to fire exactly on the beat, compensating for WS round-trip latency.

```typescript
type BeatPayload = {
  at_unix_ms: number;   // Unix epoch milliseconds — when the beat should fire
  bpm: number;          // current estimated tempo in beats per minute
  confidence: number;   // [0.0, 1.0], BeatNet output confidence
};
```

**Notes:**
- Frontend should use `at_unix_ms - Date.now()` to compute a scheduling delay.
- A negative delay (beat already passed) should be treated as fire-immediately.
- `confidence` below 0.3 may indicate unreliable tempo; frontend can choose to ignore.

---

### `model_status`

Emitted when any model changes state (loading on boot, ready after warmup, error if init failed). Also sent once per model immediately after `welcome` to report initial state.

```typescript
type ModelStatusPayload = {
  name: string;                              // model identifier, e.g. "beatnet"
  state: "loading" | "ready" | "error";
  detail?: string;                           // optional human-readable note, e.g. error message
};
```

---

### `error`

Sent when the server encounters a non-fatal protocol or processing error. The connection remains open.

```typescript
type ErrorPayload = {
  code: string;    // machine-readable error code (see below)
  message: string; // human-readable description
};
```

**Error codes (v1):**

| Code | Meaning |
|------|---------|
| `BAD_HELLO` | `hello` was malformed or missing required fields |
| `UNSUPPORTED_SAMPLE_RATE` | `sample_rate` was not 48000 |
| `VERSION_MISMATCH` | `client_version` major version incompatible with server |
| `DECODE_FAILED` | Opus decode of `audio_frame.opus_bytes` failed |
| `MODEL_NOT_READY` | Frame received before any model is in `ready` state |
| `INTERNAL` | Unclassified server error |

---

## Reconnection

The client is responsible for reconnection. Recommended strategy:

1. On disconnect, wait 500 ms, then attempt reconnect.
2. On repeated failure, use exponential backoff capped at 10 s.
3. On successful reconnect, resend `hello` before any `audio_frame`.
4. The backend treats each new connection as a fresh session; no state is preserved across reconnects.

---

## Versioning

- The protocol version is communicated via `hello.client_version` and `welcome.server_version`.
- Semver major version must match for a session to proceed. If they differ, the server sends `error { code: "VERSION_MISMATCH" }` and closes the connection with code 4000.
- Minor and patch differences are tolerated. Both sides ignore unknown keys (forward compatibility).

---

## Reserved / Future Messages

The following message types are reserved for v2 and v3. They must not be sent in v1. Clients and servers must silently ignore them if received.

```typescript
// v2 — genre and mood classification (MusiCNN)
// { "type": "genre_changed", "payload": { "genre": string, "confidence": number } }
// { "type": "mood_changed",  "payload": { "valence": number, "arousal": number } }

// v2 — Demucs stem levels
// { "type": "stem_levels", "payload": { "vocals": number, "bass": number, "drums": number, "other": number } }

// v3 — Whisper lyric events
// { "type": "lyric", "payload": { "text": string, "at_unix_ms": number } }
```
