from __future__ import annotations

"""
WebSocket handler for /ws/audio.

Lifecycle per connection:
  1. Accept TCP upgrade.
  2. Wait for `hello` envelope — validate; reply `welcome`.
  3. Send `model_status` for every known model.
  4. Loop: receive `audio_frame` → decode Opus → resample → BeatNet.infer
     → send `beat` for each new beat.
  5. On disconnect or exception: log and close cleanly.

Per-connection mutable state is kept in _ConnectionState to avoid globals.
"""

from dataclasses import dataclass

from fastapi import WebSocket, WebSocketDisconnect

import mojo.debug as _debug_mod
from mojo import __version__
from mojo.audio.decode import opus_to_pcm, resample_for_beatnet
from mojo.ws.protocol import (
    ERR_BAD_HELLO,
    ERR_DECODE_FAILED,
    ERR_INTERNAL,
    ERR_MODEL_NOT_READY,
    Envelope,
    decode_audio_frame,
    decode_envelope,
    decode_hello,
    encode_beat,
    encode_error,
    encode_model_status,
    encode_welcome,
)

# Log every N-th frame receipt to avoid per-frame spam
_LOG_EVERY_N_FRAMES = 50

# ---------------------------------------------------------------------------
# Active connection tracking
# ---------------------------------------------------------------------------

_active_connections: int = 0


def connection_count() -> int:
    """Return current number of active WS connections."""
    return _active_connections


# ---------------------------------------------------------------------------
# Connection-level state
# ---------------------------------------------------------------------------


@dataclass
class _ConnectionState:
    stream_anchor_ts_ms: int | None = None
    frames_received: int = 0
    hello_done: bool = False
    beatnet_wrapper: object | None = None  # BeatNetWrapper | None


# ---------------------------------------------------------------------------
# Main handler
# ---------------------------------------------------------------------------


async def audio_ws_handler(websocket: WebSocket) -> None:
    """
    Entry point for /ws/audio WebSocket connections.

    Called once per connection by FastAPI. Runs until the client disconnects
    or the server shuts down.
    """
    global _active_connections  # noqa: PLW0603
    await websocket.accept()
    _active_connections += 1

    client = websocket.client
    client_label = f"{client.host}:{client.port}" if client else "unknown"
    _debug_mod.log.info("ws.server", "client_connected", {"client": client_label})

    state = _ConnectionState()

    # Resolve BeatNet wrapper from registry
    from mojo.models.registry import get_registry
    registry = get_registry()
    if registry is not None:
        state.beatnet_wrapper = registry.get("beatnet")

    try:
        await _run_loop(websocket, state, client_label)
    except WebSocketDisconnect:
        _debug_mod.log.info("ws.server", "client_disconnected", {"client": client_label})
    except Exception as exc:  # noqa: BLE001
        _debug_mod.log.error(
            "ws.server", "handler_exception", err=exc, ctx={"client": client_label}
        )
        try:
            await websocket.send_bytes(encode_error(ERR_INTERNAL, str(exc)))
        except Exception:  # noqa: BLE001 S110
            pass
    finally:
        _active_connections -= 1


async def _run_loop(
    websocket: WebSocket,
    state: _ConnectionState,
    client_label: str,
) -> None:
    """Inner receive loop — separated for clarity."""
    while True:
        raw = await websocket.receive_bytes()

        envelope = decode_envelope(raw)
        if envelope is None:
            await websocket.send_bytes(encode_error(ERR_BAD_HELLO, "Unparseable envelope"))
            continue

        if not state.hello_done:
            await _handle_hello_phase(websocket, envelope, state, client_label)
            continue

        if envelope.type == "audio_frame":
            await _handle_audio_frame(websocket, envelope.payload, state)
        # Unknown types are silently ignored per forward-compatibility spec


async def _handle_hello_phase(
    websocket: WebSocket,
    envelope: Envelope,
    state: _ConnectionState,
    client_label: str,
) -> None:
    """Handle the mandatory hello/welcome handshake."""
    if envelope.type != "hello":
        await websocket.send_bytes(
            encode_error(ERR_BAD_HELLO, "First message must be type=hello")
        )
        return

    hello = decode_hello(envelope.payload)
    if hello is None:
        await websocket.send_bytes(
            encode_error(ERR_BAD_HELLO, "hello payload missing required fields")
        )
        return

    # Determine which models are ready
    from mojo.models.registry import get_registry
    registry = get_registry()
    enabled_models: list[str] = []
    if registry is not None:
        enabled_models = [
            name
            for name, st in registry.status().items()
            if st in ("loaded", "ready")
        ]

    # Send welcome
    await websocket.send_bytes(encode_welcome(__version__, enabled_models))
    state.hello_done = True
    _debug_mod.log.info(
        "ws.server",
        "handshake_complete",
        {"client": client_label, "client_version": hello.client_version},
    )

    # Send model_status for each known model
    if registry is not None:
        for name, st in registry.status().items():
            proto_state = _map_model_state(st)
            await websocket.send_bytes(encode_model_status(name, proto_state))

    # Reset BeatNet stream for fresh connection
    if state.beatnet_wrapper is not None and hasattr(state.beatnet_wrapper, "reset_stream"):
        state.beatnet_wrapper.reset_stream()  # type: ignore[union-attr]


async def _handle_audio_frame(
    websocket: WebSocket,
    payload: dict[str, object],
    state: _ConnectionState,
) -> None:
    """Decode one audio frame and run BeatNet inference."""
    frame = decode_audio_frame(payload)
    if frame is None:
        await websocket.send_bytes(
            encode_error(ERR_DECODE_FAILED, "audio_frame payload invalid")
        )
        return

    # Defensive: client shouldn't send speech frames, but skip if it does
    if frame.is_speech:
        return

    state.frames_received += 1

    # Set stream anchor on first non-speech frame
    if state.stream_anchor_ts_ms is None:
        state.stream_anchor_ts_ms = frame.ts_unix_ms

    # Sparse frame-receipt logging
    if state.frames_received % _LOG_EVERY_N_FRAMES == 0:
        _debug_mod.log.debug(
            "ws.server",
            "frame_batch",
            {"count": state.frames_received, "last_ts": frame.ts_unix_ms},
        )

    # Opus decode
    try:
        pcm_48k = opus_to_pcm(frame.opus_bytes)
    except Exception as exc:  # noqa: BLE001
        _debug_mod.log.error("ws.server", "opus_decode_failed", err=exc)
        await websocket.send_bytes(encode_error(ERR_DECODE_FAILED, str(exc)))
        return

    # Resample to 22050 Hz for BeatNet
    try:
        pcm_22k = resample_for_beatnet(pcm_48k)
    except Exception as exc:  # noqa: BLE001
        _debug_mod.log.error("ws.server", "resample_failed", err=exc)
        await websocket.send_bytes(encode_error(ERR_INTERNAL, "Resample failed"))
        return

    # BeatNet inference
    wrapper = state.beatnet_wrapper
    if wrapper is None:
        await websocket.send_bytes(
            encode_error(ERR_MODEL_NOT_READY, "beatnet not loaded")
        )
        return

    try:
        beat_events = wrapper.infer(  # type: ignore[union-attr]
            pcm_22k, stream_anchor_ts_ms=state.stream_anchor_ts_ms
        )
    except Exception as exc:  # noqa: BLE001
        _debug_mod.log.error("ws.server", "beatnet_infer_failed", err=exc)
        return

    # Emit beat events
    for beat in beat_events:
        await websocket.send_bytes(
            encode_beat(
                at_unix_ms=beat.at_unix_ms,
                bpm=beat.bpm,
                confidence=beat.confidence,
            )
        )
        _debug_mod.log.debug(
            "ws.server",
            "beat_emitted",
            {"at": beat.at_unix_ms, "bpm": beat.bpm, "confidence": beat.confidence},
        )


def _map_model_state(registry_state: str) -> str:
    """Map ModelRegistry state strings to protocol model_status states."""
    return {
        "loaded": "ready",
        "loading": "loading",
        "error": "error",
        "disabled": "error",
        "stub": "error",
    }.get(registry_state, "error")
