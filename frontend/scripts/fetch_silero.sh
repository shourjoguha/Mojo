#!/usr/bin/env bash
# fetch_silero.sh — Download Silero VAD v4 ONNX to frontend/public/models/
# Idempotent: skips if the file already exists and is non-empty.
# Usage: bash frontend/scripts/fetch_silero.sh

set -euo pipefail

DEST="$(cd "$(dirname "$0")/.." && pwd)/public/models/silero_vad.onnx"
URL="https://github.com/snakers4/silero-vad/raw/master/src/silero_vad/data/silero_vad.onnx"

if [ -s "$DEST" ]; then
  echo "[fetch_silero] silero_vad.onnx already present at $DEST — skipping"
  exit 0
fi

echo "[fetch_silero] Downloading Silero VAD v4 ONNX..."
echo "[fetch_silero]   from: $URL"
echo "[fetch_silero]   to:   $DEST"

mkdir -p "$(dirname "$DEST")"
curl -L --progress-bar -o "$DEST" "$URL"

if [ -s "$DEST" ]; then
  echo "[fetch_silero] Done. Size: $(du -sh "$DEST" | cut -f1)"
else
  echo "[fetch_silero] ERROR: download failed or file is empty." >&2
  rm -f "$DEST"
  exit 1
fi
