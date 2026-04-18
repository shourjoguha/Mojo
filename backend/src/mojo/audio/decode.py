from __future__ import annotations

import numpy as np


def opus_to_pcm(frame: bytes, sr: int = 48000) -> np.ndarray:
    """
    Decode a single Opus-encoded frame to a mono float32 PCM array.

    Args:
        frame: Raw Opus packet bytes (one 100ms chunk as sent over the WS).
        sr:    Expected sample rate in Hz. Backend always uses 48000.

    Returns:
        1-D float32 ndarray of length (sr * chunk_ms / 1000).

    # TODO(M2): Implement using pyogg.OpusDecoder. Initialise a decoder once
    #           per WebSocket connection (or per-process if stateless) and call
    #           decode() here. Resample to 22050 Hz after decode for BeatNet
    #           consumption (see 02_audio_pipeline.md step 2).
    """
    raise NotImplementedError(
        "opus_to_pcm is not yet implemented — targeted for milestone M2. "
        "See backend/src/mojo/audio/decode.py TODO(M2)."
    )
