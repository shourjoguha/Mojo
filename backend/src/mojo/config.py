from __future__ import annotations

import os
import tomllib
from functools import lru_cache
from pathlib import Path
from typing import Annotated

from pydantic import BaseModel, Field


# ---------------------------------------------------------------------------
# app.toml models
# ---------------------------------------------------------------------------


class ServerConfig(BaseModel):
    frontend_port: int = 5173
    backend_port: int = 8787


class FeaturesConfig(BaseModel):
    vad_enabled: bool = True
    beat_tracking: bool = True
    separation: bool = False
    genre_mood: bool = False
    asr: bool = False
    rpm_avatars: bool = False
    spotify_overlay: bool = False


class LoggingModulesConfig(BaseModel):
    """Per-module log level overrides. Keys are stable snake_case module names."""

    model_config = {"extra": "allow"}


class LoggingConfig(BaseModel):
    level: str = "info"
    sink: str = "stdout+ring"
    ring_size: Annotated[int, Field(gt=0)] = 2000
    modules: LoggingModulesConfig = Field(default_factory=LoggingModulesConfig)


class DebugConfig(BaseModel):
    overlay_mode: str = "available"


class AppConfig(BaseModel):
    server: ServerConfig = Field(default_factory=ServerConfig)
    features: FeaturesConfig = Field(default_factory=FeaturesConfig)
    logging: LoggingConfig = Field(default_factory=LoggingConfig)
    debug: DebugConfig = Field(default_factory=DebugConfig)


# ---------------------------------------------------------------------------
# audio.toml models
# ---------------------------------------------------------------------------


class CaptureConfig(BaseModel):
    sample_rate: int = 48000
    echo_cancellation: bool = False
    noise_suppression: bool = False
    auto_gain_control: bool = False


class VadConfig(BaseModel):
    model: str = "silero_v4"
    threshold: float = 0.5
    hangover_ms: int = 200


class OnsetConfig(BaseModel):
    enabled: bool = True
    method: str = "spectral_flux"
    threshold: float = 1.5


class FeaturesAudioConfig(BaseModel):
    fft_size: int = 1024
    mel_bands: int = 32
    window: str = "hann"
    onset: OnsetConfig = Field(default_factory=OnsetConfig)


class TransportConfig(BaseModel):
    opus_bitrate_kbps: int = 48
    chunk_ms: int = 100


class BehaviorConfig(BaseModel):
    visuals_react_during_speech: bool = False


class AudioConfig(BaseModel):
    capture: CaptureConfig = Field(default_factory=CaptureConfig)
    vad: VadConfig = Field(default_factory=VadConfig)
    features: FeaturesAudioConfig = Field(default_factory=FeaturesAudioConfig)
    transport: TransportConfig = Field(default_factory=TransportConfig)
    behavior: BehaviorConfig = Field(default_factory=BehaviorConfig)


# ---------------------------------------------------------------------------
# models.toml models
# ---------------------------------------------------------------------------


class ModelEntryConfig(BaseModel):
    name: str
    version: str
    enabled: bool = False
    backend: str = "cpu"
    weight_path: str = ""
    hf_repo: str = ""
    url: str = ""  # direct download URL (alternative to hf_repo)


class ModelsGlobalConfig(BaseModel):
    """
    The [[models.registry]] section lives under the 'models' key in models.toml.

    TOML structure:
        backend_preference = [...]   # top-level
        weights_cache_dir  = "..."   # top-level
        [[models.registry]]          # produces raw["models"]["registry"] = [...]
            name = ...
    """

    registry: list[ModelEntryConfig] = Field(default_factory=list)


class ModelsConfig(BaseModel):
    """
    Maps to the full models.toml file.

    Top-level keys: backend_preference, weights_cache_dir.
    Nested under 'models': registry list.
    """

    weights_cache_dir: str = "~/.mojo/models"
    backend_preference: list[str] = Field(default_factory=lambda: ["mps", "cpu"])
    models: ModelsGlobalConfig = Field(default_factory=ModelsGlobalConfig)

    model_config = {"extra": "allow"}


# ---------------------------------------------------------------------------
# Root config
# ---------------------------------------------------------------------------


class Config(BaseModel):
    app: AppConfig
    audio: AudioConfig
    models: ModelsConfig  # keyed fields from models.toml


# ---------------------------------------------------------------------------
# Loader
# ---------------------------------------------------------------------------

_REPO_ROOT = Path(__file__).resolve().parents[3]  # backend/src/mojo/config.py → parents[3] = Mojo/


def _resolve_config_dir(config_dir: Path | None) -> Path:
    env_override = os.environ.get("MOJO_CONFIG_DIR")
    if config_dir is not None:
        return config_dir
    if env_override:
        return Path(env_override)
    return _REPO_ROOT / "config"


def _read_toml(path: Path) -> dict[str, object]:
    """Read a TOML file; return empty dict if the file does not exist."""
    if not path.exists():
        return {}
    with path.open("rb") as fh:
        return tomllib.load(fh)  # type: ignore[return-value]


@lru_cache(maxsize=1)
def load_config(config_dir: Path | None = None) -> Config:
    """
    Parse and validate all config files.

    Raises pydantic.ValidationError on schema violations — fail fast at boot,
    not mid-request.
    """
    resolved = _resolve_config_dir(config_dir)

    raw_app = _read_toml(resolved / "app.toml")
    raw_audio = _read_toml(resolved / "audio.toml")
    raw_models = _read_toml(resolved / "models.toml")

    return Config(
        app=AppConfig.model_validate(raw_app),
        audio=AudioConfig.model_validate(raw_audio),
        models=ModelsConfig.model_validate(raw_models),
    )
