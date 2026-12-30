# photo-enlarge

Interni alat za uvećanje fotografija sa web interfejsom. Servis prima zahteve za uvećanje, drži ih u redu i pokreće više obrada istovremeno. U interfejsu se dodaju fotografije, podese parametri, pokrene obrada jedne ili cele grupe i preuzmu rezultati, pojedinačno ili kao ZIP.

## Pokretanje

Potrebni su Node 24, [uv](https://docs.astral.sh/uv/), `podman-compose` (ili `docker compose`) i `make`.

```bash
nvm install   # samo prvi put: Node verzija iz .nvmrc, za ovog korisnika
make run      # .env, zavisnosti, baza, servis i web
```

Adrese servisa i web aplikacije su u `.env` (podrazumevano 4310 i 4320). Otvoriti `http://127.0.0.1:4320`, pa „Dodaj fotografije"; probne slike su u `samples/`.

`make run` je samo za razvoj i nikad se ne izlaže internetu. Javni servis na https://enlarge-photo.digitalcube.work postavlja se kako piše u [docs/deploy.md](docs/deploy.md).

Sistemski Node se ne menja: `make` komande same uzimaju Node 24 iz [nvm](https://github.com/nvm-sh/nvm)-a (`scripts/with-node.sh`). Za ručni rad u terminalu prvo uraditi `nvm use`.

## Komande

| Komanda                                                | Šta radi                                                                       |
| ------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `make run`                                             | servis i web zajedno, uz ponovno učitavanje pri izmeni                         |
| `make check`                                           | `make lint` (Biome, provera tipova, ruff) i `make test`                        |
| `make deploy`                                          | postavlja poslednji commit kao javni servis ([docs/deploy.md](docs/deploy.md)) |
| `make db-up` / `make db-down`                          | podiže / zaustavlja bazu; podaci ostaju                                        |
| `make models`                                          | preuzima modele za uvećanje; `make test` to radi sam                           |
| `make bench`                                           | meri brzinu i memoriju, upisuje [docs/benchmarks.md](docs/benchmarks.md)       |
| `make mac-check`                                       | da li je Mac dostupan za testiranje ([docs/mac.md](docs/mac.md))               |
| `make mac-sync`, `mac-setup`, `mac-bench`, `mac-fetch` | test procesora na Mac-u, tim redom                                             |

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
- **Dodavanje fotografije.** Pregledač šalje fajl u vola, pa zove `POST /udc/photos.add` sa ID-jem fajla. Servis iz slike čita dimenzije i format i upisuje red u `photos`. Fajl koji nije ispravna slika odmah briše iz vola.
- **Događaji.** Istorija fotografije je u memento: `GET /memento/entities/photo/<id>/events?locale=sr`. Rečenice su u `server/templates/`.
- **Pristup.** Aplikacija nema prijavu, pa servis sluša samo na `127.0.0.1`. Ko može da mu pristupi, može da čita i menja sve. Na javnoj adresi lozinku traži nginx.
- **Web.** U razvoju ga služi Vite. Uz `NODE_ENV=production` servis sam služi `web/dist` (`server/src/web.ts`).
- **Jedan servis po bazi.** Novi start povlači vola i memento ključ prethodnog i vraća u red poslove koji su bili u obradi.

## Interfejs

Adresa bira ekran: `?photo=<id>` je fotografija, `?group=<id>` grupa, `?view=groups` spisak grupa, a bez toga je lista fotografija. U `web/src/` je po folder za svaku celinu: `photos`, `compare`, `params`, `presets`, `jobs`, `batches`.

- **Panel sa parametrima** nastaje iz `GET /enlarge/params`. Nov parametar se dodaje samo u `processor/enlarge/params.py`; kontrolu bira njegov tip, a `advanced` ga sklanja u napredna podešavanja. Servis šemu čita jednom, pa ga posle izmene procesora treba ponovo pokrenuti.
- **Poređenje** (`compare/`) deli original i obradu, ili dve obrade, klizačem. Tasteri: strelice pomeraju klizač (sa Shift brže), držanje `A` ili `B` prikazuje celu levu ili desnu sliku, `L` uključuje lupu, a klik je zakači. Izbor slika, zum, klizač i lupa su u adresi, pa link otvara isti pogled.
- **Zum** od 100 % je jedan piksel rezultata na jedan piksel ekrana. Manja slika se razvlači na veličinu veće. Slika se dekodira jednom, u `decode.worker.ts`, a pomeranje samo ponovo crta vidljivi deo; preračunavanje koordinata je u `geometry.ts`.
- **Dodavanje** prima više fajlova i foldere; istovremeno šalje tri. Fajlovi koji još čekaju postoje samo u toj strani, pa se zatvaranjem gube.
- **Izbor** u listi drži `App`, pa preživljava pretragu i otvaranje fotografije, ali ne i osvežavanje strane. Akcije nad izborom su `bulk_actions` u `collections/photos/view.yaml`.
- **Grupa** radi na servisu i ne zavisi od otvorene strane. Procena trajanja je iz poslednjih 20 obrada istim modelom, srazmerno broju piksela originala; bez njih procene nema.
- **Tekstovi** su u `web/src/text/sr.ts`. Biblioteka u ključevima ne razlikuje velika i mala slova. Nov jezik je fajl sa istim ključevima i jedan red u `web/src/text/index.ts`. Naslovi i opisi parametara stižu iz procesora, a nazivi polja iz `collections/<ime>/schema.json`.
- **Brisanje.** `photos` i `jobs` se kroz `udc/mutate` samo čitaju. Akcije `photos.remove` i `jobs.remove` uz red brišu i fajlove iz vola.

## Obrada

Red je tabela `jobs`; `server/src/jobs/queue.ts` uzima poslove redom i za svaki pokreće `enlarge`. U `.env` se podešavaju `ENLARGE_CONCURRENCY` (obrada istovremeno) i `ENLARGE_THREADS_PER_JOB` (niti po obradi). Kad nisu zadati, obrada dobija 8 niti, a istovremeno ih radi koliko staje u broj jezgara. Parametar `threads` na samom poslu ima prednost.

| Poziv                         | Sadržaj                                     | Odgovor                                                    |
| ----------------------------- | ------------------------------------------- | ---------------------------------------------------------- |
| `GET /enlarge/params`         |                                             | modeli i šema parametara iz procesora                      |
| `POST /udc/jobs.create`       | `photo_id`, `params` ili `preset`           | `id`                                                       |
| `POST /udc/jobs.create_batch` | `photo_ids` (do 500), `params` ili `preset` | `batch_id`, `ids`                                          |
| `POST /udc/jobs.cancel`       | `id`                                        |                                                            |
| `POST /udc/jobs.cancel_batch` | `batch_id`                                  | `canceled`: koliko ih je otkazano                          |
| `POST /udc/jobs.retry`        | `id` neuspelog ili otkazanog posla          |                                                            |
| `POST /udc/jobs.retry_failed` | `batch_id`                                  | `retried`: koliko neuspelih je vraćeno u red               |
| `POST /udc/jobs.remove`       | `id` posla koji ne čeka i ne radi           | briše i njegov rezultat                                    |
| `POST /udc/photos.remove`     | `id` fotografije                            | briše i njene obrade i rezultate                           |
| `POST /udc/jobs.batch`        | `batch_id`                                  | broj poslova po stanju, ukupan napredak                    |
| `POST /udc/jobs.batches`      | `limit`                                     | poslednje grupe, isto stanje kao `jobs.batch`              |
| `POST /udc/jobs.estimate`     | `photo_ids`, `model`                        | `seconds` ili `null` ako nema istorije                     |
| `GET /enlarge/results.zip`    | `?batch=<batch_id>`                         | ZIP sa svim rezultatima grupe                              |
| `POST /udc/photos.archive`    | `photo_ids`                                 | `url` ZIP-a sa poslednjim rezultatom svake; važi 10 minuta |
| `POST /udc/read`              | `collection: "jobs"`, `id`                  | jedan posao                                                |
| `GET /udc/changes`            | `?collections=jobs`                         | SSE tok: ID-jevi promenjenih poslova                       |

- Tipovi zahteva i odgovora su u `server/src/actions.ts`, koji koristi i web aplikacija.
- `preset` je naziv iz kolekcije `presets`. Šta nije zadato dobija podrazumevanu vrednost, i sve vrednosti ostaju upisane na poslu.
- Vrednosti parametara proverava procesor. Loš parametar zato ne odbija zahtev, nego daje posao u stanju `failed` sa porukom.
- Tok šalje samo ID-jeve; klijent zatim čita posao. Kad promena ima mnogo, ID-jevi izostaju i treba osvežiti sve što je na ekranu. `UdcDataView` to radi sam.
- ZIP nastaje dok se šalje, bez privremenih fajlova. Nazivi su `<originalni-naziv>_<faktor>x_<model>.<format>`, a isti dobijaju nastavak ` (2)`.
- Rezultat je u vola: instanca `results`, sa ID-jem fotografije, i fajl `result_file_id`.
- Privremeni fajlovi su u folderu `work` pored `STORAGE_PATH`. Servis ga prazni pri startu.
