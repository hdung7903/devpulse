#!/usr/bin/env sh
# Tải giọng Piper tiếng Việt (vais1000 medium) vào assets/piper/, ghim commit HuggingFace + kiểm sha256.
set -eu
DIR="${1:-$(dirname "$0")/../assets/piper}"
REV="6f75de497640247e030d7607ac2a5fe335b6f8e9"
BASE="https://huggingface.co/rhasspy/piper-voices/resolve/$REV/vi/vi_VN/vais1000/medium"
NAME="vi_VN-vais1000-medium"
mkdir -p "$DIR"
cd "$DIR"
for f in "$NAME.onnx" "$NAME.onnx.json"; do
  if [ -s "$f" ]; then echo "đã có $f"; continue; fi
  echo "tải $f"
  curl -fsSL -o "$f.part" "$BASE/$f"
  mv "$f.part" "$f"
done
sha256sum -c - <<SUMS
0567643f67b8329a46b3f0b549befc58e1e7e21ef558677768068d23a41d8471  $NAME.onnx
19240ab1eb13e5eb9c7dd00f9d1de5db08ff88d591c5008cbd24f1a25f51e13a  $NAME.onnx.json
SUMS
