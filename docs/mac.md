# Mac za testiranje

Sve se razvija na serveru (`igor-test-max`) i mora da radi na njemu. Mac (M3 Max) služi samo za testiranje: kod se kopira tamo, pokrene, a rezultati se vrate. Mac nije uvek uključen i njegovo odsustvo ne sme da zaustavi običan rad.

## Provera

Svaki tiket koji zahteva Mac počinje sa:

```bash
make mac-check
```

Skripta proba SSH vezu i na Mac-u ne radi ništa drugo. `scripts/mac-check.sh` vraća 0 ako je Mac dostupan, a 1 ako nije; `make` neuspeh uvek prijavljuje kao 2. Adresa se menja promenljivama `MAC_SSH_HOST` (`127.0.0.1`), `MAC_SSH_PORT` (`22023`) i `MAC_SSH_USER` (`igor`).

Ako Mac nije dostupan, sesija staje i pita osobu (needs-you) da pokrene tunel.

Ako port odgovara, ali server ne poznaje SSH ključ Mac-a, `make mac-check` to kaže posebno i ispiše kako se otisak poredi. Tada tunel ne treba ponovo pokretati. Ključ se upisuje u `known_hosts` tek kad osoba potvrdi da je otisak isti.

## Test procesora

| Komanda          | Šta radi                                                                                                                                             |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `make mac-sync`  | kopira `processor/` i `samples/` na Mac, bez modela, okruženja i keša                                                                                |
| `make mac-setup` | pravi okruženje sa istom verzijom Python-a kao na serveru i priprema modele koji nedostaju                                                           |
| `make mac-bench` | meri brzinu i memoriju, prvo na GPU-u pa na procesoru; prekinuto merenje se nastavlja                                                                |
| `make mac-fetch` | vraća rezultate u `var/mac/`, poredi slike sa serverskim i dopunjuje [benchmarks.md](benchmarks.md); pada ako se slike razlikuju više od dozvoljenog |

Redosled je takav kakav je u tabeli. Pre `mac-fetch` na serveru mora da postoji i njegovo merenje (`make bench`).

- Novo merenje od početka: obrisati `var/bench-*.json` u test folderu na Mac-u.
- Kad se promeni `tools/convert_models.py`, postojeći modeli se ne prave ponovo. Na Mac-u obrisati odgovarajući `processor/models/*.onnx`, pa `make mac-setup`.
- Za probe: `scripts/mac.sh run < skripta.sh` izvršava skriptu na Mac-u, u test folderu i sa istim okruženjem.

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

## Šta je naučeno o CoreML-u

- **Format mora biti `MLProgram`.** Podrazumevani `NeuralNetwork` računa u manjoj preciznosti i menja sliku: `x4plus` do 39 od 255 nivoa. `MLProgram` odstupa oko 0,01 nivoa, a brži je od Mac CPU-a pet i više puta.
- **Veličina pločice mora biti poznata pri učitavanju.** Modeli primaju bilo koju veličinu, pa procesor za CoreML zaključava stranice na `tile`. Sve pločice jedne slike su iste veličine, i na ivici.
- **CoreML podržava najviše pet dimenzija, a ONNX Runtime mu ne prosleđuje `Gather`.** SwinIR je zato bio iscepkan na 37 delova i jedna pločica je trajala 12,6 s. Konverzija sada pravi istu mrežu bez toga: jedan deo, 0,7 s.
- **Prva pločica je spora**, jer CoreML tada priprema model. Kod `swinir` učitavanje i priprema traju desetak sekundi po fotografiji.
- **Memorija GPU-a se ne vidi u `ru_maxrss`**, pa procesor na Mac-u čita `phys_footprint`.
- **CoreML keš i Python podrazumevano pišu van test foldera** (`~/Library/Caches/python3`, `~/.cache/uv`). `scripts/mac.sh` ih preusmerava u test folder, preko `CFFIXED_USER_HOME` i `UV_*` promenljivih.
- **CoreML keš raste.** Svako pokretanje doda nov, do 64 MB, i stari ne koristi ponovo; posle ovog testa bilo ga je 2 GB. Sme da se obriše: `rm -rf ~/work/photo-enlarge-test/home`.
- **Na Mac CPU-u su bolja samo brza jezgra**: 14 niti je sporije od 10, pa `threads = 0` na Mac-u bira broj brzih jezgara.
- **Prenos kroz tunel je spor** (oko 900 MB slika za nekoliko minuta) i ne treba ga pokretati dok merenje traje.
- **ONNX Runtime i na Mac-u šalje telemetriju Microsoft-u.** `scripts/mac.sh` je isključuje za sve što pokrene, a procesor to radi i sam.
