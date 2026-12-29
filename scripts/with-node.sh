#!/usr/bin/env bash
# Pokreće komandu na Node verziji iz .nvmrc, bez menjanja sistemskog Node-a.
set -euo pipefail
want=$(cat "$(dirname "$0")/../.nvmrc")
if [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null)" != "$want" ]; then
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  if [ ! -s "$NVM_DIR/nvm.sh" ]; then
    echo "Potreban je Node $want. Instalirati nvm (https://github.com/nvm-sh/nvm), pa: nvm install" >&2
    exit 1
  fi
  # nvm.sh ne podnosi `set -u` / `set -e`
  set +eu
  . "$NVM_DIR/nvm.sh" --no-use
  nvm use --silent "$want" || { echo "Node $want nije instaliran: nvm install $want" >&2; exit 1; }
  set -eu
fi
exec "$@"
