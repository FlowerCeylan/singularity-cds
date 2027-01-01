#!/usr/bin/env bash
set -euo pipefail

# Resolve repository root even when double-clicked from macOS Finder
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${REPO_ROOT}"

# Ensure Homebrew (Apple Silicon & Intel, including keg-only node@22), pnpm, and Node managers are on PATH
export PATH="/opt/homebrew/opt/node@22/bin:/usr/local/opt/node@22/bin:/opt/homebrew/bin:/usr/local/bin:${HOME}/Library/pnpm:${HOME}/.local/share/pnpm:${HOME}/.volta/bin:${HOME}/.fnm/current/bin:${PATH}"
if [ -s "${HOME}/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1091
  source "${HOME}/.nvm/nvm.sh"
fi

echo "========================================================"
echo "  Singularity Turntable — macOS Desktop App Launcher"
echo "========================================================"

if ! command -v node >/dev/null 2>&1; then
  echo "[Error] Node.js not found. Please install Node.js 22.13+:"
  echo "        brew install node@22 pnpm ffmpeg"
  exit 1
fi

NODE_VER="$(node -v | sed 's/^v//')"
NODE_MAJOR="$(echo "${NODE_VER}" | cut -d. -f1)"
NODE_MINOR="$(echo "${NODE_VER}" | cut -d. -f2)"

if [ "${NODE_MAJOR}" -lt 22 ] || { [ "${NODE_MAJOR}" -eq 22 ] && [ "${NODE_MINOR}" -lt 13 ]; }; then
  echo "[Error] Node.js v${NODE_VER} detected, but >= 22.13.0 is required for built-in node:sqlite."
  echo "        Upgrade via: brew install node@22  or  nvm install 22"
  exit 1
fi

if ! command -v pnpm >/dev/null 2>&1; then
  echo "[Info] pnpm not found — installing pnpm automatically..."
  if command -v brew >/dev/null 2>&1; then
    brew install pnpm
  elif command -v corepack >/dev/null 2>&1; then
    corepack enable pnpm && corepack prepare pnpm@latest --activate
  else
    npm install -g pnpm
  fi
fi

# Install & rebuild automatically whenever dependencies are missing or git HEAD changed
CURRENT_REV="$(git rev-parse HEAD 2>/dev/null || echo 'no-git')"
BUILT_REV="$(cat .last-build-rev 2>/dev/null || echo '')"

if [ ! -d "node_modules" ] \
  || [ ! -d "apps/desktop/node_modules/electron/dist" ] \
  || [ ! -d "apps/web/node_modules/three" ] \
  || [ ! -d "apps/server/node_modules/@mf-creations/neteasecloudmusicapi" ] \
  || [ "${CURRENT_REV}" != "${BUILT_REV}" ]; then
  echo "[Info] Syncing workspace dependencies (Three.js 3D + NetEase VIP API + Electron)..."
  pnpm install
  echo "[Info] Building Singularity Turntable desktop bundles..."
  pnpm build
  printf '%s\n' "${CURRENT_REV}" > .last-build-rev
fi

export VINYL_NODE_BIN="$(command -v node)"
echo "[Ready] Launching Singularity Turntable macOS Desktop App..."
exec pnpm --filter @vinyl/desktop start
