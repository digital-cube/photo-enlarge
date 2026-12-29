# photo-enlarge

Interni alat za uvećanje fotografija sa web interfejsom. Za sada postoje kostur (servis, baza, kolekcije i ekran sa fotografijama) i procesor koji uvećava fotografiju iz komandne linije. Servis ga još ne poziva.

## Pokretanje

Potrebni su Node 24, [uv](https://docs.astral.sh/uv/), `podman-compose` (ili `docker compose`) i `make`.

```bash
nvm install   # samo prvi put: Node verzija iz .nvmrc, za ovog korisnika
make run      # .env, zavisnosti, baza, servis i web
```

Adrese servisa i web aplikacije su u `.env` (podrazumevano 4310 i 4320). Otvoriti `http://127.0.0.1:4320`, pa „Dodaj fotografije"; probne slike su u `samples/`.

Sistemski Node se ne menja: `make` komande same uzimaju Node 24 iz [nvm](https://github.com/nvm-sh/nvm)-a (`scripts/with-node.sh`). Za ručni rad u terminalu prvo uraditi `nvm use`.

## Komande

| Komanda                       | Šta radi                                                                 |
| ----------------------------- | ------------------------------------------------------------------------ |
| `make run`                    | servis i web zajedno, uz ponovno učitavanje pri izmeni                   |
| `make check`                  | `make lint` (Biome, provera tipova, ruff) i `make test`                  |
| `make db-up` / `make db-down` | podiže / zaustavlja bazu; podaci ostaju                                  |
| `make models`                 | preuzima modele za uvećanje; `make test` to radi sam                     |
| `make bench`                  | meri brzinu i memoriju, upisuje [docs/benchmarks.md](docs/benchmarks.md) |
| `make mac-check`              | da li je Mac dostupan za testiranje ([docs/mac.md](docs/mac.md))         |

`make env` pravi `.env` sa nasumičnom lozinkom i prvim slobodnim portovima. Svaki checkout ima svoj `.env` i svoju bazu, pa više njih može da radi istovremeno.

## Kako je složeno

| Folder         | Sadržaj                                                                       |
| -------------- | ----------------------------------------------------------------------------- |
| `server/`      | jedan Fastify proces: jsudc na `/udc`, vola na `/vola`, memento na `/memento` |
| `web/`         | React + Vite                                                                  |
| `collections/` | jsudc kolekcije `photos`, `presets`, `jobs`                                   |
| `processor/`   | Python program koji uvećava fotografiju ([README](processor/README.md))       |
| `samples/`     | probne fotografije                                                            |

- **Baza.** Sva tri dela koriste jednu PostgreSQL bazu. Servis pri startu primenjuje migracije, a svaki deo ima svoju tabelu migracija (razlog je u `server/src/db/migrate.ts`).
- **Izmena tabele.** Promeniti `server/src/db/schema.ts` i `collections/<ime>/schema.json`, pa u `server/` pokrenuti `npm run db:generate`.
- **Dodavanje fotografije.** Pregledač šalje fajl u vola, pa zove `POST /udc/photos.add` sa ID-jem fajla. Servis iz slike čita dimenzije i format i upisuje red u `photos`.
- **Pristup.** Prijave nema, pa servis sluša samo na `127.0.0.1`. Ko može da mu pristupi, može da čita i menja sve.
- **Jedan servis po bazi.** Novi start povlači vola ključ prethodnog.
