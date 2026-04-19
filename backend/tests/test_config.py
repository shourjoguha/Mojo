from __future__ import annotations

"""Tests for config loading and schema validation."""

import tempfile
from pathlib import Path

import pytest

from mojo.config import (
    AppConfig,
    AudioConfig,
    Config,
    ModelEntryConfig,
    ModelsConfig,
    load_config,
)


def _write_toml(directory: Path, filename: str, content: str) -> None:
    (directory / filename).write_text(content, encoding="utf-8")


@pytest.fixture()
def config_dir(tmp_path: Path) -> Path:
    """Write minimal valid TOML files to a temp directory."""
    _write_toml(
        tmp_path,
        "app.toml",
        """\
[server]
frontend_port = 5173
backend_port  = 8787

[features]
vad_enabled   = true
beat_tracking = true
separation    = false
genre_mood    = false
asr           = false
rpm_avatars   = false
spotify_overlay = false

[logging]
level     = "info"
sink      = "stdout+ring"
ring_size = 2000

[logging.modules]

[debug]
overlay_mode = "available"
""",
    )
    _write_toml(
        tmp_path,
        "audio.toml",
        """\
[capture]
sample_rate       = 48000
echo_cancellation = false
noise_suppression = false
auto_gain_control = false

[vad]
model       = "silero_v4"
threshold   = 0.5
hangover_ms = 200

[features]
fft_size  = 1024
mel_bands = 32
window    = "hann"

[features.onset]
enabled   = true
method    = "spectral_flux"
threshold = 1.5

[transport]
opus_bitrate_kbps = 48
chunk_ms          = 100

[behavior]
visuals_react_during_speech = false
""",
    )
    _write_toml(
        tmp_path,
        "models.toml",
        """\
backend_preference = ["mps", "cpu"]
weights_cache_dir  = "~/.mojo/models/"

[[models.registry]]
name    = "beatnet"
version = "1.0"
enabled = true
backend = "cpu"

[[models.registry]]
name    = "silero_vad"
version = "v4"
enabled = true
backend = "wasm"
""",
    )
    return tmp_path


def test_load_config_succeeds(config_dir: Path) -> None:
    """load_config() parses all three TOML files without raising."""
    # Clear lru_cache so we pick up the temp dir
    load_config.cache_clear()
    cfg = load_config(config_dir=config_dir)
    assert isinstance(cfg, Config)


def test_server_config(config_dir: Path) -> None:
    load_config.cache_clear()
    cfg = load_config(config_dir=config_dir)
    assert cfg.app.server.backend_port == 8787
    assert cfg.app.server.frontend_port == 5173


def test_features_config(config_dir: Path) -> None:
    load_config.cache_clear()
    cfg = load_config(config_dir=config_dir)
    assert cfg.app.features.beat_tracking is True
    assert cfg.app.features.separation is False


def test_logging_config(config_dir: Path) -> None:
    load_config.cache_clear()
    cfg = load_config(config_dir=config_dir)
    assert cfg.app.logging.level == "info"
    assert cfg.app.logging.ring_size == 2000


def test_audio_config(config_dir: Path) -> None:
    load_config.cache_clear()
    cfg = load_config(config_dir=config_dir)
    assert cfg.audio.capture.sample_rate == 48000
    assert cfg.audio.vad.threshold == 0.5
    assert cfg.audio.transport.chunk_ms == 100


def test_models_registry_parsed(config_dir: Path) -> None:
    load_config.cache_clear()
    cfg = load_config(config_dir=config_dir)
    registry = cfg.models.models.registry
    assert len(registry) == 2
    names = {e.name for e in registry}
    assert "beatnet" in names
    assert "silero_vad" in names


def test_models_backend_preference(config_dir: Path) -> None:
    load_config.cache_clear()
    cfg = load_config(config_dir=config_dir)
    assert cfg.models.backend_preference == ["mps", "cpu"]


def test_missing_toml_uses_defaults(tmp_path: Path) -> None:
    """Empty config dir should still parse with all defaults."""
    load_config.cache_clear()
    cfg = load_config(config_dir=tmp_path)
    assert isinstance(cfg, Config)
    assert cfg.app.server.backend_port == 8787
