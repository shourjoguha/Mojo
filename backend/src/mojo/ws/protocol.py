from __future__ import annotations

"""
WS message schemas — msgpack-encoded binary frames over /ws/audio.

Canonical spec: shared/schema/messages.md (source of truth).
This module mirrors that spec for the Python side: pydantic models for
validation, msgpack helpers for encode/decode.

Envelope on the wire:
    { "type": str, "payload": { ... } }

Both sides ignore unknown keys inside payload for forward compatibility.
"""

import msgpack  # type: ignore[import-untyped]
from pydantic import BaseModel, field_validator

import mojo.debug as _debug_mod


# ---------------------------------------------------------------------------
# Pydantic models — validated on decode
# ---------------------------------------------------------------------------


class HelloPayload(BaseModel):
    """Client → Server: first message, must arrive before any audio_frame."""

    client_version: str
    sample_rate: int

    @field_validator("sample_rate")
    @classmethod
    def _check_sr(cls, v: int) -> int:
        if v != 48_000:
            raise ValueError(f"sample_rate must be 48000, got {v}")
        return v


class AudioFramePayload(BaseModel):
    """Client → Server: one 100ms Opus-encoded audio chunk."""

    ts_unix_ms: int
    opus_bytes: bytes
    is_speech: bool

    model_config = {"arbitrary_types_allowed": True}


class WelcomePayload(BaseModel):
    """Server → Client: sent immediately after a valid hello."""

    server_version: str
    enabled_models: list[str]


class BeatPayload(BaseModel):
    """Server → Client: emitted on each detected beat."""

    at_unix_ms: int
    bpm: float
    confidence: float


class ModelStatusPayload(BaseModel):
    """Server → Client: model lifecycle state change."""

    name: str
    state: str          # "loading" | "ready" | "error"
    detail: str | None = None


class ErrorPayload(BaseModel):
    """Server → Client: non-fatal protocol or processing error."""

    code: str
    message: str


# ---------------------------------------------------------------------------
# Envelope
# ---------------------------------------------------------------------------


class Envelope(BaseModel):
    """Top-level msgpack envelope: { type, payload }."""

    type: str
    payload: dict[str, object]

    model_config = {"arbitrary_types_allowed": True}


# ---------------------------------------------------------------------------
# Error codes (v1)
# ---------------------------------------------------------------------------

ERR_BAD_HELLO = "BAD_HELLO"
ERR_UNSUPPORTED_SAMPLE_RATE = "UNSUPPORTED_SAMPLE_RATE"
ERR_VERSION_MISMATCH = "VERSION_MISMATCH"
ERR_DECODE_FAILED = "DECODE_FAILED"
ERR_MODEL_NOT_READY = "MODEL_NOT_READY"
ERR_INTERNAL = "INTERNAL"


# ---------------------------------------------------------------------------
# Encode helpers — server → client
# ---------------------------------------------------------------------------


def encode_welcome(server_version: str, enabled_models: list[str]) -> bytes:
    return _pack({
        "type": "welcome",
        "payload": {
            "server_version": server_version,
            "enabled_models": enabled_models,
        },
    })


def encode_beat(at_unix_ms: int, bpm: float, confidence: float) -> bytes:
    return _pack({
        "type": "beat",
        "payload": {
            "at_unix_ms": at_unix_ms,
            "bpm": bpm,
            "confidence": confidence,
        },
    })


def encode_model_status(name: str, state: str, detail: str | None = None) -> bytes:
    payload: dict[str, object] = {"name": name, "state": state}
    if detail is not None:
        payload["detail"] = detail
    return _pack({"type": "model_status", "payload": payload})


def encode_error(code: str, message: str) -> bytes:
    return _pack({
        "type": "error",
        "payload": {"code": code, "message": message},
    })


# ---------------------------------------------------------------------------
# Decode helpers — client → server
# ---------------------------------------------------------------------------


def decode_envelope(raw: bytes) -> Envelope | None:
    """
    Unpack raw msgpack bytes into an Envelope.

    Returns None and logs a warning if the bytes are unparseable.
    """
    try:
        data: object = msgpack.unpackb(raw, raw=False)
    except Exception as exc:  # noqa: BLE001
        _debug_mod.log.warn("ws.protocol", "unpack_failed", {"error": str(exc)})
        return None

    if not isinstance(data, dict):
        _debug_mod.log.warn("ws.protocol", "envelope_not_dict", {"type": type(data).__name__})
        return None

    msg_type = data.get("type")
    payload = data.get("payload", {})

    if not isinstance(msg_type, str):
        _debug_mod.log.warn("ws.protocol", "missing_type_field")
        return None

    if not isinstance(payload, dict):
        payload = {}

    return Envelope(type=msg_type, payload=payload)


def decode_hello(payload: dict[str, object]) -> HelloPayload | None:
    """Parse and validate a hello payload. Returns None on validation error."""
    try:
        return HelloPayload.model_validate(payload)
    except Exception as exc:  # noqa: BLE001
        _debug_mod.log.warn("ws.protocol", "hello_parse_failed", {"error": str(exc)})
        return None


def decode_audio_frame(payload: dict[str, object]) -> AudioFramePayload | None:
    """Parse and validate an audio_frame payload. Returns None on validation error."""
    try:
        # msgpack delivers bytes as bytes; opus_bytes may be memoryview or bytes
        raw_opus = payload.get("opus_bytes", b"")
        if isinstance(raw_opus, memoryview):
            payload = {**payload, "opus_bytes": bytes(raw_opus)}
        return AudioFramePayload.model_validate(payload)
    except Exception as exc:  # noqa: BLE001
        _debug_mod.log.warn("ws.protocol", "audio_frame_parse_failed", {"error": str(exc)})
        return None


# ---------------------------------------------------------------------------
# Internal
# ---------------------------------------------------------------------------


def _pack(obj: dict[str, object]) -> bytes:
    return msgpack.packb(obj, use_bin_type=True)  # type: ignore[no-any-return]
