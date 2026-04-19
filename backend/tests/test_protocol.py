from __future__ import annotations

"""Tests for WS protocol encode/decode roundtrips."""

import msgpack
import pytest

from mojo.ws.protocol import (
    ERR_BAD_HELLO,
    ERR_DECODE_FAILED,
    ERR_INTERNAL,
    ERR_MODEL_NOT_READY,
    ERR_UNSUPPORTED_SAMPLE_RATE,
    ERR_VERSION_MISMATCH,
    AudioFramePayload,
    BeatPayload,
    Envelope,
    ErrorPayload,
    HelloPayload,
    ModelStatusPayload,
    WelcomePayload,
    decode_audio_frame,
    decode_envelope,
    decode_hello,
    encode_beat,
    encode_error,
    encode_model_status,
    encode_welcome,
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _pack(obj: dict[str, object]) -> bytes:
    return msgpack.packb(obj, use_bin_type=True)


def _unpack(data: bytes) -> dict[str, object]:
    return msgpack.unpackb(data, raw=False)  # type: ignore[return-value]


# ---------------------------------------------------------------------------
# Envelope decode
# ---------------------------------------------------------------------------


def test_decode_envelope_valid() -> None:
    raw = _pack({"type": "hello", "payload": {"client_version": "1.0.0", "sample_rate": 48000}})
    env = decode_envelope(raw)
    assert env is not None
    assert env.type == "hello"
    assert env.payload["client_version"] == "1.0.0"


def test_decode_envelope_missing_type_returns_none() -> None:
    raw = _pack({"payload": {}})
    assert decode_envelope(raw) is None


def test_decode_envelope_not_dict_returns_none() -> None:
    raw = msgpack.packb([1, 2, 3], use_bin_type=True)
    assert decode_envelope(raw) is None


def test_decode_envelope_garbage_returns_none() -> None:
    assert decode_envelope(b"\xff\xfe garbage") is None


# ---------------------------------------------------------------------------
# hello / welcome roundtrip
# ---------------------------------------------------------------------------


def test_hello_decode_valid() -> None:
    payload = {"client_version": "1.0.0", "sample_rate": 48000}
    hello = decode_hello(payload)
    assert hello is not None
    assert hello.client_version == "1.0.0"
    assert hello.sample_rate == 48000


def test_hello_decode_bad_sample_rate_returns_none() -> None:
    payload = {"client_version": "1.0.0", "sample_rate": 44100}
    assert decode_hello(payload) is None


def test_hello_decode_missing_fields_returns_none() -> None:
    assert decode_hello({"client_version": "1.0.0"}) is None


def test_welcome_encode_decode() -> None:
    encoded = encode_welcome("0.1.0", ["beatnet"])
    data = _unpack(encoded)
    assert data["type"] == "welcome"
    payload = data["payload"]
    assert isinstance(payload, dict)
    assert payload["server_version"] == "0.1.0"
    assert payload["enabled_models"] == ["beatnet"]


def test_welcome_encode_empty_models() -> None:
    encoded = encode_welcome("0.1.0", [])
    data = _unpack(encoded)
    assert data["payload"]["enabled_models"] == []  # type: ignore[index]


# ---------------------------------------------------------------------------
# audio_frame decode
# ---------------------------------------------------------------------------


def test_audio_frame_decode_valid() -> None:
    opus_data = b"\x00" * 100
    payload: dict[str, object] = {
        "ts_unix_ms": 1_700_000_000_000,
        "opus_bytes": opus_data,
        "is_speech": False,
    }
    frame = decode_audio_frame(payload)
    assert frame is not None
    assert frame.ts_unix_ms == 1_700_000_000_000
    assert frame.is_speech is False
    assert frame.opus_bytes == opus_data


def test_audio_frame_decode_missing_ts_returns_none() -> None:
    payload: dict[str, object] = {"opus_bytes": b"\x00", "is_speech": False}
    assert decode_audio_frame(payload) is None


def test_audio_frame_accepts_memoryview_opus() -> None:
    """msgpack can deliver bytes as memoryview; decode should handle it."""
    mv = memoryview(b"\x01\x02\x03")
    payload: dict[str, object] = {
        "ts_unix_ms": 1000,
        "opus_bytes": mv,
        "is_speech": False,
    }
    frame = decode_audio_frame(payload)
    assert frame is not None
    assert frame.opus_bytes == b"\x01\x02\x03"


# ---------------------------------------------------------------------------
# beat encode
# ---------------------------------------------------------------------------


def test_beat_encode_decode() -> None:
    encoded = encode_beat(at_unix_ms=1_700_000_001_234, bpm=128.0, confidence=0.9)
    data = _unpack(encoded)
    assert data["type"] == "beat"
    payload = data["payload"]
    assert isinstance(payload, dict)
    assert payload["at_unix_ms"] == 1_700_000_001_234
    assert payload["bpm"] == 128.0
    assert payload["confidence"] == 0.9


def test_beat_payload_model() -> None:
    b = BeatPayload(at_unix_ms=100, bpm=120.0, confidence=0.75)
    assert b.bpm == 120.0


# ---------------------------------------------------------------------------
# model_status encode
# ---------------------------------------------------------------------------


def test_model_status_encode_ready() -> None:
    encoded = encode_model_status("beatnet", "ready")
    data = _unpack(encoded)
    assert data["type"] == "model_status"
    payload = data["payload"]
    assert isinstance(payload, dict)
    assert payload["name"] == "beatnet"
    assert payload["state"] == "ready"
    assert "detail" not in payload


def test_model_status_encode_error_with_detail() -> None:
    encoded = encode_model_status("beatnet", "error", detail="weights not found")
    data = _unpack(encoded)
    assert isinstance(data["payload"], dict)
    assert data["payload"]["detail"] == "weights not found"  # type: ignore[index]


# ---------------------------------------------------------------------------
# error encode
# ---------------------------------------------------------------------------


def test_error_encode_decode() -> None:
    encoded = encode_error(ERR_BAD_HELLO, "First message must be hello")
    data = _unpack(encoded)
    assert data["type"] == "error"
    payload = data["payload"]
    assert isinstance(payload, dict)
    assert payload["code"] == ERR_BAD_HELLO
    assert "First message" in str(payload["message"])


def test_all_error_codes_defined() -> None:
    """Smoke-test that all v1 error code constants are non-empty strings."""
    for code in (
        ERR_BAD_HELLO,
        ERR_UNSUPPORTED_SAMPLE_RATE,
        ERR_VERSION_MISMATCH,
        ERR_DECODE_FAILED,
        ERR_MODEL_NOT_READY,
        ERR_INTERNAL,
    ):
        assert isinstance(code, str) and len(code) > 0


# ---------------------------------------------------------------------------
# Full msgpack roundtrip (binary frame)
# ---------------------------------------------------------------------------


def test_full_roundtrip_hello_welcome() -> None:
    """Simulate a client sending hello and server replying welcome."""
    # Client encodes hello
    hello_raw = _pack({"type": "hello", "payload": {"client_version": "1.0.0", "sample_rate": 48000}})
    env = decode_envelope(hello_raw)
    assert env is not None
    hello = decode_hello(env.payload)
    assert hello is not None

    # Server encodes welcome
    welcome_raw = encode_welcome("0.1.0", ["beatnet"])
    welcome_data = _unpack(welcome_raw)
    assert welcome_data["type"] == "welcome"
