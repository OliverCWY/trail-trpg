@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ============================================================
echo   星穹旅途 v10 · Svelte 5 + 规则池全栈多人跑团引擎
echo ============================================================

where bun >nul 2>nul
if %errorlevel%==0 (
  if not exist "node_modules" bun install
  if not exist "client\dist\index.html" bun run build
  bun run serve
  goto :end
)

where node >nul 2>nul
if %errorlevel%==0 (
  if not exist "node_modules" call npm install
  if not exist "client\dist\index.html" call npm run build
  node server.mjs
  goto :end
)

echo [错误] 未检测到 Bun 或 Node.js (18+)，请先安装。
:end
pause
