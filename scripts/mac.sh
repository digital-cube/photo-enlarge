#!/usr/bin/env bash
# Rad sa Mac-om preko tunela: mac.sh sync|setup|bench|fetch|run. Opis je u docs/mac.md.
# Na Mac-u se sve (uv keš, Python, modeli, privremeni fajlovi) drži u $folder.
set -euo pipefail
cd "$(dirname "$0")/.."

host=${MAC_SSH_HOST:-127.0.0.1}
port=${MAC_SSH_PORT:-22023}
user=${MAC_SSH_USER:-igor}
folder=work/photo-enlarge-test # u odnosu na početni folder korisnika
ssh=(ssh -p "$port" -o BatchMode=yes -o ConnectTimeout=5 -o ServerAliveInterval=15)

# Izvrši skriptu sa standardnog ulaza na Mac-u, u test folderu i sa lokalnim okruženjem.
remote() {
  { cat <<PROLOG; cat; } | "${ssh[@]}" "$user@$host" 'bash -s'
set -euo pipefail
mkdir -p "\$HOME/$folder" && cd "\$HOME/$folder"
root=\$PWD
mkdir -p tmp var home
export PATH="/opt/homebrew/bin:\$PATH" TMPDIR="\$root/tmp"
export UV_CACHE_DIR="\$root/.uv/cache" UV_PYTHON_INSTALL_DIR="\$root/.uv/python"
export UV_PYTHON=$(cd processor && uv run --frozen python -c 'import platform; print(platform.python_version())')
export UV_PYTHON_PREFERENCE=only-managed UV_NO_CONFIG=1
export ORT_DISABLE_TELEMETRY=1 CFFIXED_USER_HOME="\$root/home" # CoreML keš inače ide u ~/Library
PROLOG
}

case ${1:-} in
  sync)
    remote </dev/null
    # Izuzeti fajlovi se na Mac-u ni ne brišu, pa okruženje i modeli preživljavaju.
    rsync -az --delete -e "${ssh[*]}" \
      --exclude .venv --exclude models --exclude __pycache__ \
      --exclude .pytest_cache --exclude .ruff_cache \
      processor samples "$user@$host:$folder/"
    echo "Kopirano u ~/$folder"
    ;;
  setup)
    remote <<'MAC'
cd processor
uv sync --frozen
if [ "$(ls models/*.onnx 2>/dev/null | wc -l)" -lt 4 ]; then
  uv run --frozen --isolated --group convert python tools/convert_models.py
fi
uv run --frozen python -c 'import platform, onnxruntime as ort; print("Python", platform.python_version(), "ONNX Runtime", ort.__version__, ort.get_available_providers())'
MAC
    ;;
  bench)
    remote <<'MAC'
uptime
cd processor
for device in coreml cpu; do uv run --frozen python tools/bench.py --device "$device"; done
MAC
    ;;
  run) # skripta sa standardnog ulaza, za probe
    remote
    ;;
  fetch)
    mkdir -p var/mac
    rsync -a -e "${ssh[*]}" "$user@$host:$folder/var/" var/mac/
    echo "Rezultati su u var/mac/"
    ;;
  *)
    echo "Upotreba: $0 sync|setup|bench|fetch|run" >&2
    exit 2
    ;;
esac
