#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

echo "============================================================"
echo "  星穹旅途 v10 · Svelte 5 + 规则池全栈多人跑团引擎"
echo "============================================================"

if command -v bun >/dev/null 2>&1; then
  [ -d "node_modules" ] || bun install
  [ -f "client/dist/index.html" ] || bun run build
  exec bun run serve
elif command -v node >/dev/null 2>&1; then
  [ -d "node_modules" ] || npm install
  [ -f "client/dist/index.html" ] || npm run build
  exec node server.mjs
else
  echo "[错误] 未检测到 Bun 或 Node.js (18+)。"
  exit 1
fi
