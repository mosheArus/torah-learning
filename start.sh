#!/bin/bash
# One command to run the whole app in dev mode:
#   ./start.sh
# Picks the Node version from .nvmrc, then runs `pnpm start`, which launches
# the server (127.0.0.1:8765) and the Vite client (localhost:5174, hot reload)
# together. Both logs stream here, prefixed [server] / [web]. Ctrl+C stops both.
set -e
cd "$(dirname "$0")"

export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [ -s "$NVM_DIR/nvm.sh" ]; then
  . "$NVM_DIR/nvm.sh"
  nvm use --silent >/dev/null || { echo "Node $(cat .nvmrc) is not installed. Run: nvm install $(cat .nvmrc)"; exit 1; }
fi

echo "node $(node -v) · server http://127.0.0.1:8765 · client http://localhost:5174"
exec pnpm start
