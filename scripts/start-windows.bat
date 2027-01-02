@echo off
setlocal enabledelayedexpansion

cd /d "%~dp0\.."

echo ========================================================
echo   Singularity Turntable - Windows Desktop App Launcher
echo ========================================================

where node >nul 2>nul
if errorlevel 1 (
  echo [Error] Node.js not found. Please install Node.js 22.13+:
  echo         winget install OpenJS.NodeJS.LTS
  pause
  exit /b 1
)

for /f "delims=" %%v in ('node -p "const [a,b]=process.versions.node.split('.').map(Number); (a>22||(a===22&&b>=13)) ? 'OK' : process.versions.node"') do set NODE_CHECK=%%v
if not "%NODE_CHECK%"=="OK" (
  echo [Error] Node.js v%NODE_CHECK% detected, but ^>= 22.13.0 is required for built-in node:sqlite.
  echo         Upgrade via: winget install OpenJS.NodeJS.LTS
  pause
  exit /b 1
)

where pnpm >nul 2>nul
if errorlevel 1 (
  echo [Info] pnpm not found - enabling via corepack or npm...
  call corepack enable pnpm >nul 2>nul
  where pnpm >nul 2>nul
  if errorlevel 1 (
    call npm install -g pnpm
  )
)

set CURRENT_REV=no-git
for /f "delims=" %%r in ('git rev-parse HEAD 2^>nul') do set CURRENT_REV=%%r
set BUILT_REV=
if exist .last-build-rev (
  set /p BUILT_REV=<.last-build-rev
)

set NEED_BUILD=0
if not exist node_modules set NEED_BUILD=1
if not exist apps\desktop\node_modules\electron\dist set NEED_BUILD=1
if not exist apps\web\node_modules\three set NEED_BUILD=1
if not exist apps\server\node_modules\@mf-creations\neteasecloudmusicapi set NEED_BUILD=1
if not exist apps\web\dist\index.html set NEED_BUILD=1
if not exist apps\server\dist\index.js set NEED_BUILD=1
if not "%CURRENT_REV%"=="%BUILT_REV%" set NEED_BUILD=1

if "%NEED_BUILD%"=="1" (
  echo [Info] Syncing dependencies ^(Three.js 3D + NetEase VIP API + Electron^)...
  call pnpm install
  if errorlevel 1 (
    echo [Error] pnpm install failed.
    pause
    exit /b 1
  )
  echo [Info] Building Singularity Turntable desktop bundles...
  call pnpm build
  if errorlevel 1 (
    echo [Error] pnpm build failed.
    pause
    exit /b 1
  )
  echo %CURRENT_REV%>.last-build-rev
)

for /f "delims=" %%n in ('where node') do (
  set VINYL_NODE_BIN=%%n
  goto :found_node
)
:found_node

echo [Ready] Launching Singularity Turntable Windows Desktop App...
call pnpm --filter @vinyl/desktop start
endlocal
