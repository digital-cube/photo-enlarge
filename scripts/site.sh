#!/usr/bin/env bash
# Javna adresa u lokalnom nginx-u: site.sh on|off|password. Opis je u docs/deploy.md.
set -euo pipefail
cd "$(dirname "$0")/.."

site=enlarge-photo.digitalcube.work
target=/etc/nginx/sites-available/$site
htpasswd=/etc/nginx/enlarge-photo.htpasswd
config=$HOME/.config/photo-enlarge
user=photo

# Lozinka ostaje u fajlu koji čita samo vlasnik; nginx dobija njen heš.
new_password() {
  mkdir -p "$config"
  chmod 700 "$config"
  (umask 077 && od -An -N18 -tx1 /dev/urandom | tr -d ' \n' >"$config/site-password")
}

install_password() {
  [ -s "$config/site-password" ] || new_password
  printf '%s:%s\n' "$user" "$(openssl passwd -6 -stdin <"$config/site-password")" |
    sudo install -m 640 -o root -g www-data /dev/stdin "$htpasswd"
}

reload() { sudo nginx -t -q && sudo systemctl reload nginx; }

# Zamenjuje nginx fajl; ako provera ne prođe, vraća prethodni i ne dira nginx koji radi.
activate() {
  local backup=""
  if sudo cmp -s "$1" "$target"; then
    reload
    return
  fi
  if [ -f "$target" ]; then
    backup=$target.bak-$(date +%Y%m%d-%H%M%S)
    sudo cp -p "$target" "$backup"
  fi
  sudo install -m 644 "$1" "$target"
  sudo ln -sfn "../sites-available/$site" "/etc/nginx/sites-enabled/$site"
  if ! reload; then
    if [ -n "$backup" ]; then
      sudo cp -p "$backup" "$target"
    else
      sudo rm -f "$target" "/etc/nginx/sites-enabled/$site"
    fi
    echo "nginx provera nije prošla; vraćen je prethodni fajl" >&2
    exit 1
  fi
  echo "Instalirano: $target${backup:+ (prethodni: $backup)}"
}

# Status strane preko lokalnog nginx-a; dodatna curl podešavanja stižu sa standardnog ulaza,
# da se lozinka ne vidi u spisku procesa.
status() {
  curl -s -o /dev/null -m 15 -w '%{http_code}' -H "Host: $site" --config - http://127.0.0.1/ || true
}

case ${1:-} in
  on)
    install_password
    activate "deploy/nginx/$site.conf"
    sleep 1 # stari nginx procesi još kratko primaju zahteve
    open=$(status </dev/null)
    if [ "$open" != 401 ]; then
      echo "Bez lozinke stiže $open umesto 401: vraćam „coming soon\"" >&2
      "$0" off
      exit 1
    fi
    signed=$(printf 'user = "%s:%s"\n' "$user" "$(cat "$config/site-password")" | status)
    echo "Bez lozinke: $open, sa lozinkom: $signed. Korisnik: $user, lozinka: $config/site-password"
    [ "$signed" = 200 ] || { echo "Servis ne odgovara: make service-status" >&2; exit 1; }
    ;;
  off)
    sudo install -D -m 644 deploy/nginx/coming-soon.html "/var/www/$site/index.html"
    activate deploy/nginx/coming-soon.conf
    ;;
  password)
    new_password
    install_password
    echo "Nova lozinka je u $config/site-password (korisnik: $user)"
    ;;
  *)
    echo "Upotreba: $0 on|off|password" >&2
    exit 2
    ;;
esac
