#!/usr/bin/env bash
# Pravi .env iz .env.example: nasumična lozinka i prvi slobodni portovi. Postojeći .env ne dira.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] && exit 0

free_port() {
  local port=$1
  while (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; do port=$((port + 1)); done
  echo "$port"
}

password=$(od -An -N18 -tx1 /dev/urandom | tr -d ' \n')
db_port=$(free_port 5470)
port=$(free_port 4310)
web_port=$(free_port 4320)

umask 077
sed -e "s/change-me/$password/g" \
  -e "s/^DB_PORT=.*/DB_PORT=$db_port/" -e "s/:5470\//:$db_port\//" \
  -e "s/^PORT=.*/PORT=$port/" -e "s/^WEB_PORT=.*/WEB_PORT=$web_port/" \
  .env.example > .env
echo ".env je napravljen (baza :$db_port, servis :$port, web :$web_port)"
