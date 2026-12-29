#!/usr/bin/env bash
# Servis i web zajedno; Ctrl+C ili pad jednog gasi oba.
set -euo pipefail
cd "$(dirname "$0")/.."
trap 'trap - EXIT INT TERM; kill 0' EXIT INT TERM
npm run dev -w server &
npm run dev -w web &
wait -n
