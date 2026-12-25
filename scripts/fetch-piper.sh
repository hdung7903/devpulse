#!/usr/bin/env sh
# Tải giọng Piper tiếng Việt (vais1000 medium) vào assets/piper/
set -eu
DIR="${1:-$(dirname "$0")/../assets/piper}"
BASE="https://huggingface.co/rhasspy/piper-voices/resolve/main/vi/vi_VN/vais1000/medium"
NAME="vi_VN-vais1000-medium"
mkdir -p "$DIR"
for f in "$NAME.onnx" "$NAME.onnx.json"; do
  if [ -s "$DIR/$f" ]; then echo "đã có $f"; continue; fi
  echo "tải $f"
  curl -fsSL -o "$DIR/$f.part" "$BASE/$f"
  mv "$DIR/$f.part" "$DIR/$f"
done
