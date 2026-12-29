# photo-enlarge

Komande, struktura i kako je sistem složen: [README.md](README.md). Pre predaje mora da prođe `make check`.

## Odluke

- Web servis, podaci i interfejs: TypeScript na Node 24, sa jsudc, vola i memento kao Fastify pluginima u jednom procesu.
- Procesor za uvećanje: Python + ONNX Runtime, zaseban proces.
- `node`, `npm` i `npx` pokretati kroz `scripts/with-node.sh`, jer je sistemski Node stariji.

## Mac

Detalji i komanda za tunel su u [docs/mac.md](docs/mac.md).

- Sve se razvija i mora da radi na serveru. Mac je samo za testiranje (kod se kopira tamo, rezultati se vraćaju) i njegovo odsustvo ne sme da blokira običan rad.
- Svaki tiket koji zahteva Mac počinje sa `make mac-check`. Ako Mac nije dostupan, sesija staje i pita osobu (needs-you) da pokrene tunel, uz tačnu komandu koju `make mac-check` ispiše.
- Na Mac-u se radi samo u `~/work/photo-enlarge-test`. Ništa van tog foldera se ne menja i ništa se ne instalira u sistem bez pitanja.
- Pre teškog testa pogledati opterećenje Mac-a, jer se na njemu radi i drugo.
- Port 22022 je drugi tunel iste osobe: ne koristiti ga.
