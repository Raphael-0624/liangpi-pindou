#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${1:-dev}"
OUTPUT_DIR="$ROOT/dist"
OUTPUT="$OUTPUT_DIR/minitool-bead-v$VERSION.zip"

node "$ROOT/tests/engine.test.js"
mkdir -p "$OUTPUT_DIR"
rm -f "$OUTPUT"

(
  cd "$ROOT/minitool-bead"
  zip -rq "$OUTPUT" . \
    -x '*.DS_Store' \
    -x '__MACOSX/*' \
    -x '._*' \
    -x '*.map'
)

unzip -t "$OUTPUT" >/dev/null
printf 'Created: %s\n' "$OUTPUT"
if command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "$OUTPUT"
fi
