#!/usr/bin/env bash
# Javni servis na ovoj mašini: deploy.sh release|install. Opis je u docs/deploy.md.
set -euo pipefail
cd "$(dirname "$0")/.."

home=$HOME/.local/share/photo-enlarge
config=$HOME/.config/photo-enlarge
units=$HOME/.config/systemd/user
keep=3 # koliko poslednjih izdanja ostaje na disku

# Podešavanja nastaju jednom; postojeća se ne diraju.
init_config() {
  mkdir -p "$home/releases" "$config"
  chmod 700 "$home" "$config"
  [ -f "$config/env" ] && return
  local password
  password=$(od -An -N18 -tx1 /dev/urandom | tr -d ' \n')
  (
    umask 077
    cat >"$config/env" <<ENV
# Podešavanja javnog servisa photo-enlarge; značenje je u .env.example.
# PORT mora da bude isti kao u deploy/nginx/enlarge-photo.digitalcube.work.conf.
POSTGRES_PASSWORD=$password
DB_PORT=5490
DATABASE_URL=postgresql://photo_enlarge:$password@127.0.0.1:5490/photo_enlarge
HOST=127.0.0.1
PORT=4400
STORAGE_PATH=$home/storage
LOG_LEVEL=info
ENLARGE_CONCURRENCY=
ENLARGE_THREADS_PER_JOB=
ENV
  )
  echo "Napravljena su podešavanja: $config/env"
}

install_units() {
  init_config
  if [ ! -e "$home/current" ]; then
    echo "Nijedna verzija još nije postavljena: make deploy" >&2
    exit 1
  fi
  mkdir -p "$units"
  install -m 644 deploy/systemd/photo-enlarge-db.service deploy/systemd/photo-enlarge.service "$units/"
  systemctl --user daemon-reload
  systemctl --user enable --quiet photo-enlarge-db.service photo-enlarge.service
  if [ "$(loginctl show-user "$USER" --property=Linger --value)" != yes ]; then
    loginctl enable-linger "$USER" # bez ovoga se posle restarta mašine čeka prijava korisnika
  fi
}

# Servis odgovara kad radi i web i API; prvi start čeka bazu i migracije.
healthy() {
  local port path
  port=$(sed -n 's/^PORT=//p' "$config/env")
  for _ in $(seq 120); do
    for path in / /enlarge/params /vola/health/ready; do
      curl -fsS -m 10 -o /dev/null "http://127.0.0.1:$port$path" 2>/dev/null || { sleep 0.5; continue 2; }
    done
    return 0
  done
  return 1
}

release() {
  if [ -n "$(git status --porcelain)" ]; then
    echo "Ima nekomitovanih izmena, a postavlja se samo ono što je u commit-u." >&2
    exit 1
  fi
  init_config
  local previous
  # dir nije local: čita ga i trap na izlazu
  dir=$home/releases/$(date +%Y%m%d-%H%M%S)-$(git rev-parse --short HEAD)
  previous=$(readlink "$home/current" || true)

  echo "Gradi se $dir"
  mkdir "$dir"
  trap 'rm -rf "$dir"' EXIT # nedovršeno izdanje ne ostaje
  git archive HEAD | tar -x -C "$dir"
  mkdir "$dir/processor/models"
  cp processor/models/*.onnx "$dir/processor/models/"
  (cd "$dir/processor" && uv sync --frozen --no-dev --quiet)
  make --no-print-directory -C "$dir" build
  (cd "$dir" && scripts/with-node.sh npm prune --omit=dev --no-audit --no-fund --silent)
  trap - EXIT

  ln -sfn "$dir" "$home/current"
  install_units
  systemctl --user restart photo-enlarge.service
  if ! healthy; then
    echo "Nova verzija ne odgovara. Poslednji red loga:" >&2
    journalctl --user -u photo-enlarge.service -n 1 --no-pager >&2
    if [ -n "$previous" ]; then
      ln -sfn "$previous" "$home/current"
      systemctl --user restart photo-enlarge.service
      echo "Vraćena je prethodna verzija: $previous" >&2
    fi
    exit 1
  fi
  echo "Radi $(basename "$dir")"
  # Nazivi počinju datumom, pa je redosled po nazivu i redosled po vremenu.
  find "$home/releases" -mindepth 1 -maxdepth 1 -type d | sort | head -n -$keep |
    { grep -vxF -e "$dir" -e "${previous:-$dir}" || true; } | xargs -r rm -rf
}

case ${1:-} in
  release) release ;;
  install)
    install_units
    systemctl --user restart photo-enlarge.service
    healthy || { echo "Servis ne odgovara: make service-logs" >&2; exit 1; }
    echo "Servis radi"
    ;;
  *)
    echo "Upotreba: $0 release|install" >&2
    exit 2
    ;;
esac
