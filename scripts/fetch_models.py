"""
fetch_models.py — Download model weights declared in config/models.toml.

Idempotent: skips files that already exist with the correct size.
Weights are cached to ~/.mojo/models/<model_name>/.

Usage:
    python scripts/fetch_models.py
    uv run --project backend python scripts/fetch_models.py
"""
from __future__ import annotations

import os
import sys
import urllib.request
import urllib.error
from pathlib import Path
from typing import Any

# ---------------------------------------------------------------------------
# Logging: use central mojo logger if available, else plain print.
# ---------------------------------------------------------------------------
try:
    sys.path.insert(0, str(Path(__file__).parent.parent / "backend" / "src"))
    from mojo.debug import log  # type: ignore[import]

    def _info(msg: str) -> None:
        log.info("fetch_models", msg, {})

    def _warn(msg: str) -> None:
        log.warn("fetch_models", msg, {})

    def _error(msg: str) -> None:
        log.error("fetch_models", msg, {}, None)

except ImportError:  # noqa: BLE001 — expected before backend is installed
    def _info(msg: str) -> None:
        print(f"[fetch_models] {msg}")

    def _warn(msg: str) -> None:
        print(f"[fetch_models] WARN  {msg}", file=sys.stderr)

    def _error(msg: str) -> None:
        print(f"[fetch_models] ERROR {msg}", file=sys.stderr)


# ---------------------------------------------------------------------------
# TOML loading (stdlib tomllib in 3.11+)
# ---------------------------------------------------------------------------
import tomllib  # available in Python 3.11+


def _load_models_config() -> dict[str, Any]:
    config_path = Path(__file__).parent.parent / "config" / "models.toml"
    if not config_path.exists():
        _error(f"config/models.toml not found at {config_path}")
        sys.exit(1)
    with config_path.open("rb") as fh:
        return tomllib.load(fh)


# ---------------------------------------------------------------------------
# Download helpers
# ---------------------------------------------------------------------------
_CACHE_ROOT = Path.home() / ".mojo" / "models"


def _dest_path(model_name: str, filename: str) -> Path:
    return _CACHE_ROOT / model_name / filename


def _file_size_matches(path: Path, expected_bytes: int | None) -> bool:
    if not path.exists():
        return False
    if expected_bytes is None:
        return True  # no size check configured — presence is enough
    return path.stat().st_size == expected_bytes


def _download_url(url: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".tmp")
    _info(f"  Downloading {url}")
    try:
        with urllib.request.urlopen(url) as response, tmp.open("wb") as out:  # noqa: S310
            total = int(response.headers.get("Content-Length", 0))
            downloaded = 0
            chunk_size = 1 << 16  # 64 KB
            while chunk := response.read(chunk_size):
                out.write(chunk)
                downloaded += len(chunk)
                if total:
                    pct = downloaded * 100 // total
                    print(f"\r    {pct:3d}%  {downloaded // 1024} KB / {total // 1024} KB", end="", flush=True)
        print()
        tmp.rename(dest)
    except Exception:
        tmp.unlink(missing_ok=True)
        raise


def _fetch_huggingface(model_name: str, repo_id: str, filename: str, expected_bytes: int | None) -> None:
    dest = _dest_path(model_name, filename)
    if _file_size_matches(dest, expected_bytes):
        _info(f"  {filename} already present — skipping")
        return
    try:
        from huggingface_hub import hf_hub_download  # type: ignore[import]
    except ImportError:
        _error("huggingface_hub is not installed. Run: uv add huggingface_hub")
        sys.exit(1)
    _info(f"  Fetching {repo_id}/{filename} from HuggingFace Hub")
    cached = hf_hub_download(repo_id=repo_id, filename=filename, local_dir=str(dest.parent))
    fetched = Path(cached)
    if fetched != dest:
        dest.parent.mkdir(parents=True, exist_ok=True)
        fetched.rename(dest)
    _info(f"  Saved to {dest}")


def _fetch_direct(model_name: str, url: str, filename: str, expected_bytes: int | None) -> None:
    dest = _dest_path(model_name, filename)
    if _file_size_matches(dest, expected_bytes):
        _info(f"  {filename} already present — skipping")
        return
    _download_url(url, dest)
    _info(f"  Saved to {dest}")


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------
def main() -> None:
    config = _load_models_config()
    models: dict[str, Any] = config.get("models", {})

    if not models:
        _info("No models defined in config/models.toml — nothing to fetch.")
        return

    fetched = 0
    skipped = 0
    errors = 0

    for model_name, model_cfg in models.items():
        if not model_cfg.get("enabled", True):
            _info(f"[{model_name}] disabled — skipping")
            skipped += 1
            continue

        _info(f"[{model_name}]")
        files: list[dict[str, Any]] = model_cfg.get("files", [])
        if not files:
            _warn(f"  No files listed for {model_name} — nothing to fetch")
            continue

        for file_entry in files:
            filename: str = file_entry["filename"]
            expected_bytes: int | None = file_entry.get("size_bytes")
            source_type: str = file_entry.get("source", "url")

            try:
                if source_type == "huggingface":
                    repo_id: str = file_entry["repo_id"]
                    _fetch_huggingface(model_name, repo_id, filename, expected_bytes)
                elif source_type == "url":
                    url: str = file_entry["url"]
                    _fetch_direct(model_name, url, filename, expected_bytes)
                else:
                    _warn(f"  Unknown source type '{source_type}' for {filename} — skipping")
                    continue
                fetched += 1
            except Exception as exc:  # noqa: BLE001
                _error(f"  Failed to fetch {filename}: {exc}")
                errors += 1

    _info(f"Done. fetched={fetched} skipped={skipped} errors={errors}")
    if errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
