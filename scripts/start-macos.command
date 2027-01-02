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

if ! command -v node >/dev/null 2>&1; then
  echo "[Error] Node.js not found. Please install Node.js 22.13+:"
  echo "        brew install node@22 pnpm ffmpeg"
  read -r -p "Press Enter to close..."
  exit 1
fi

set +e
node scripts/run.mjs "$@"
EXIT_CODE=$?
set -e

if [ "${EXIT_CODE}" -ne 0 ]; then
  echo ""
  echo "[Hint] If Desktop mode failed, try Browser mode: node scripts/run.mjs --web"
  read -r -p "Press Enter to close..."
  exit "${EXIT_CODE}"
fi
