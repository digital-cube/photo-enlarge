#!/usr/bin/env bash
# Da li je Mac dostupan preko obrnutog SSH tunela? Na Mac-u izvršava samo `true`.
# Izlaz 0: dostupan. Izlaz 1: nije, uz komandu za tunel koju osoba pokreće na Mac-u.
set -u
host=${MAC_SSH_HOST:-127.0.0.1}
port=${MAC_SSH_PORT:-22023}
user=${MAC_SSH_USER:-igor}

if error=$(ssh -p "$port" -o BatchMode=yes -o ConnectTimeout=5 "$user@$host" true 2>&1 </dev/null); then
  echo "Mac je dostupan"
  exit 0
fi

cat <<MSG
Mac nije dostupan ($user@$host:$port).
${error:+ssh: $error
}
Na Mac-u, u Terminal-u, pokrenuti i ostaviti da radi:

while true; do caffeinate -ims ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -R 127.0.0.1:$port:127.0.0.1:22 igor-test-max; echo "Tunel je pao, ponovo za 10 s"; sleep 10; done

Zatim ponovo: make mac-check
MSG
exit 1
