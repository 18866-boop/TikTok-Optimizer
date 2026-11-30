#!/bin/bash
set -e
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
TARGET_DIR="$HOME/Library/Application Support/Adobe/CEP/extensions/com.tiktokoptimizer.ae"

mkdir -p "$HOME/Library/Application Support/Adobe/CEP/extensions"
rm -rf "$TARGET_DIR"
cp -R "$SCRIPT_DIR" "$TARGET_DIR"

for v in 10 11 12 13 14; do
  defaults write "com.adobe.CSXS.$v" PlayerDebugMode 1
done

echo "✅ Installed TikTok Optimizer AE Extension to: $TARGET_DIR"
echo "👉 Restart Adobe After Effects, then open: Window -> Extensions -> TikTok Optimizer"
