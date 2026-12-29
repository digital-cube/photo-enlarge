# Mac za testiranje

Sve se razvija na serveru (`igor-test-max`) i mora da radi na njemu. Mac (M3 Max) služi samo za testiranje: kod se kopira tamo, pokrene, a rezultati se vrate. Mac nije uvek uključen i njegovo odsustvo ne sme da zaustavi običan rad.

## Provera

Svaki tiket koji zahteva Mac počinje sa:

```bash
make mac-check
```

Skripta proba SSH vezu i na Mac-u ne radi ništa drugo. `scripts/mac-check.sh` vraća 0 ako je Mac dostupan, a 1 ako nije; `make` neuspeh uvek prijavljuje kao 2. Adresa se menja promenljivama `MAC_SSH_HOST` (`127.0.0.1`), `MAC_SSH_PORT` (`22023`) i `MAC_SSH_USER` (`igor`).

Ako Mac nije dostupan, sesija staje i pita osobu (needs-you) da pokrene tunel.

## Tunel

Pokreće ga osoba, u Terminal-u na Mac-u, i ostavlja da radi:

```bash
while true; do caffeinate -ims ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -R 127.0.0.1:22023:127.0.0.1:22 igor-test-max; echo "Tunel je pao, ponovo za 10 s"; sleep 10; done
```

Dok tunel radi, sa servera se ulazi sa `ssh -p 22023 igor@127.0.0.1`.

## Pravila na Mac-u

- Radi se samo u folderu `~/work/photo-enlarge-test`. Ništa van njega se ne menja.
- Ništa se ne instalira u sistem bez pitanja.
- Pre teškog testa pogledati opterećenje (`uptime`, `top -l 1 | head`), jer se na toj mašini radi i drugo.
- Port 22022 je drugi tunel iste osobe i ne koristi se.
