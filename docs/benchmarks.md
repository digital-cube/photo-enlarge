# Merenja procesora

Server je opisan prvo, a poređenje sa Mac-om je [na kraju](#mac-gpu-naspram-servera).

## Preporuka

| Posao                                | Podešavanje                         | Protok                                                 | Memorija ukupno |
| ------------------------------------ | ----------------------------------- | ------------------------------------------------------ | --------------- |
| Bulk, `x4plus` ili `swinir`          | **8 procesa × 8 niti**, pločica 256 | oko 60–70 fotografija na sat                           | oko 17 GB       |
| Isto, kad je slobodno manje od 22 GB | 16 procesa × 4 niti, pločica 128    | isti, ali jedna fotografija traje dvostruko duže       | oko 12 GB       |
| Bulk, `general`                      | 16 procesa × 4 niti, pločica 256    | oko 1300 fotografija na sat                            | oko 5 GB        |
| Jedna fotografija, što pre           | 1 proces × 16 niti                  | `general` oko 10 s, `x4plus` 1,5 min, `swinir` 2,5 min | do 2,1 GB       |

- **Više od 16 niti po procesu ne pomaže**, a 64 niti su dvaput sporije od 16. Zato `threads = 0` bira najviše 16.
- Više procesa sa manje niti uvek daje veći protok, jer niti jednog procesa čekaju jedna drugu. Ograničava ih memorija: teški modeli sa pločicom 256 traže oko 2 GB po procesu.
- Manja pločica štedi memoriju, ali ima više preklopa i jaki modeli tada vide manje okruženja.

## Koliko verovati brojevima

Server nije bio slobodan: drugi korisnici su sve vreme držali opterećenje između 40 i 80 (poslednja kolona, na 64 jezgra). Na praznoj mašini brojevi bi bili bolji. Redosled rasporeda je pouzdaniji od samih vrednosti, a razlike do oko 20% ne znače ništa. Koliko gužva utiče vidi se po `x4plus` 4 × 16: prvo merenje je dalo upola manje i zato je ponovljeno, zajedno sa `swinir` 1 × 4 i 1 × 8.

Prva tabela meri obradu pločica svih procesa istovremeno, 8–12 sekundi ili duže po redu, i iz toga računa vreme po fotografiji (bez čitanja i upisa, koji traju 1–3 s). Druga tabela su stvarna vremena od početka do kraja, za jednu po jednu fotografiju sa 16 niti; izmerena su kasnije, uz manju gužvu.

Ponoviti sa `make bench`: prekinuto merenje se nastavlja, a `uv run python tools/bench.py --fresh` u `processor/` kreće od početka. Tabele ispod upisuje skripta.

<!-- bench:početak -->

29.12.2026, AMD EPYC 9454P 48-Core Processor, 64 vCPU, bez GPU-a, ONNX Runtime 1.32.0. Preklop 32, uvećanje 4×.

### Procesi × niti (fotografija 1016×1206)

| Model   | Pločica | Procesi × niti |                      Fotografija na sat | Jedna fotografija (s) | Memorija po procesu (MB) | Opterećenje pre merenja |
| ------- | ------: | -------------- | --------------------------------------: | --------------------: | -----------------------: | ----------------------: |
| general |     256 | 1 × 4          |                                     212 |                    17 |                      300 |                      50 |
| general |     256 | 1 × 8          |                                     303 |                    12 |                      304 |                      45 |
| general |     256 | 1 × 16         |                                     403 |                     9 |                      306 |                      41 |
| general |     256 | 1 × 32         |                                     398 |                     9 |                      301 |                      40 |
| general |     256 | 1 × 64         |                                     199 |                    18 |                      300 |                      40 |
| general |     256 | 2 × 32         |                                     380 |                    19 |                      302 |                      45 |
| general |     256 | 4 × 16         |                                     587 |                    25 |                      307 |                      48 |
| general |     256 | 8 × 8          |                                     944 |                    31 |                      301 |                      49 |
| general |     256 | 16 × 4         |                                    1320 |                    44 |                      300 |                      48 |
| x4plus  |     256 | 1 × 4          |                                      17 |                   212 |                     2044 |                      53 |
| x4plus  |     256 | 1 × 8          |                                      29 |                   126 |                     2057 |                      45 |
| x4plus  |     256 | 1 × 16         |                                      43 |                    84 |                     2057 |                      39 |
| x4plus  |     256 | 1 × 32         |                                      41 |                    88 |                     2056 |                      37 |
| x4plus  |     256 | 1 × 64         |                                      20 |                   180 |                     2049 |                      40 |
| x4plus  |     256 | 2 × 32         |                                      34 |                   211 |                     2045 |                      51 |
| x4plus  |     256 | 4 × 16         |                                      48 |                   301 |                     2046 |                      53 |
| x4plus  |     256 | 8 × 8          |                                      68 |                   425 |                     2045 |                      69 |
| x4plus  |     256 | 16 × 4         | preskočeno: traži 35 GB, slobodno 25 GB |                       |                          |                         |
| swinir  |     256 | 1 × 4          |                                      13 |                   275 |                     1995 |                      79 |
| swinir  |     256 | 1 × 8          |                                      19 |                   187 |                     1998 |                      60 |
| swinir  |     256 | 1 × 16         |                                      25 |                   145 |                     2005 |                      75 |
| swinir  |     256 | 1 × 32         |                                      22 |                   162 |                     2011 |                      63 |
| swinir  |     256 | 1 × 64         |                                      10 |                   365 |                     2002 |                      59 |
| swinir  |     256 | 2 × 32         |                                      19 |                   378 |                     2000 |                      75 |
| swinir  |     256 | 4 × 16         |                                      43 |                   338 |                     2001 |                      82 |
| swinir  |     256 | 8 × 8          |                                      59 |                   489 |                     1998 |                      83 |
| swinir  |     256 | 16 × 4         | preskočeno: traži 35 GB, slobodno 25 GB |                       |                          |                         |
| x4plus  |     128 | 1 × 16         |                                      30 |                   119 |                      737 |                      56 |
| x4plus  |     128 | 4 × 16         |                                      30 |                   486 |                      736 |                      52 |
| x4plus  |     128 | 8 × 8          |                                      43 |                   675 |                      732 |                      61 |
| x4plus  |     128 | 16 × 4         |                                      70 |                   824 |                      729 |                      72 |
| swinir  |     128 | 1 × 16         |                                      18 |                   195 |                      678 |                      78 |
| swinir  |     128 | 4 × 16         |                                      21 |                   684 |                      668 |                      70 |
| swinir  |     128 | 8 × 8          |                                      31 |                   929 |                      665 |                      77 |
| swinir  |     128 | 16 × 4         |                                      59 |                   971 |                      662 |                      74 |

### Cele fotografije, od čitanja do upisa PNG-a (16 niti)

| Model   | Fotografija                       | Vreme (s) | Najveća memorija (MB) | Opterećenje pre merenja |
| ------- | --------------------------------- | --------: | --------------------: | ----------------------: |
| lanczos | graffiti-painter-1016x1206.webp   |       2.9 |                   150 |                      15 |
| lanczos | graffiti-weathered-1124x1396.webp |       3.5 |                   175 |                      15 |
| general | graffiti-painter-1016x1206.webp   |      11.1 |                   313 |                      16 |
| general | graffiti-weathered-1124x1396.webp |      13.2 |                   351 |                      17 |
| x4plus  | graffiti-painter-1016x1206.webp   |      94.0 |                  2108 |                      40 |
| x4plus  | graffiti-weathered-1124x1396.webp |     100.2 |                  2113 |                      60 |
| swinir  | graffiti-painter-1016x1206.webp   |     170.6 |                  2054 |                      43 |
| swinir  | graffiti-weathered-1124x1396.webp |     188.9 |                  2058 |                      49 |

<!-- bench:kraj -->

## Mac GPU naspram servera

**Mac GPU je brži od servera oko 5,7 puta za `general`, oko 8 puta za `x4plus` i oko 5 puta za `swinir`, uz istu sliku.** Mac CPU nije zamena: `general` i `swinir` obrađuje otprilike kao server, a `x4plus` dva do tri puta sporije.

- I kad server radi više fotografija istovremeno (najbolji raspored iz prve tabele), jedan proces na Mac GPU-u daje veći protok: oko 3 puta za `general` i `swinir`, oko 6 puta za `x4plus`.
- Drugi proces na GPU-u se ne isplati za `x4plus` i `swinir` (4–8% više), a memorija se udvostruči. Za `general` donosi oko 30%.
- `swinir` na GPU-u traži oko 6 GB, tri puta više nego na procesoru.

- Vreme je od pokretanja komande do gotovog PNG-a, za jednu po jednu fotografiju, i uključuje učitavanje modela. Server radi sa 16 niti, a Mac CPU sa 10 (samo brza jezgra; sa svih 14 je sporiji).
- Na serveru su tokom merenja radili i drugi korisnici, a na Mac-u samo uobičajeni programi (Chrome, poruke). Pre GPU merenja opterećenje Mac-a je bilo oko 2; veće vrednosti su iz Mac CPU merenja i potiču od merenja neposredno pre njih.
- Mac CPU između ponovljenih merenja varira i za trećinu, pa je ta kolona samo okvirna. GPU merenja nisu ponavljana.
- Memorija na Mac-u je `phys_footprint`, koji broji i memoriju GPU-a; na serveru je to najveći RSS.
- Dozvoljena razlika u slici je 2 od 255 nivoa. Mreža na GPU-u odstupa oko 0,01 nivoa, što se vidi samo kad vrednost padne tik uz granicu zaokruživanja i pređe na susedni nivo; još jedan nivo je ostavljen za izoštravanje. Pogrešan CoreML format odstupa i 39 nivoa, pa ga ova granica sigurno hvata.

Ponoviti postupkom iz [mac.md](mac.md). Tabele ispod upisuje `make mac-fetch`.

<!-- mac:početak -->

29.12.2026, MacBook Pro M3 Max (14 jezgara, GPU 30 jezgara, 36 GB). Opterećenje Mac-a pre pojedinih merenja: 2–28 na 14 jezgara; servera: 15–60 na 64.

### Cele fotografije: vreme (s)

| Model   | Fotografija                  | Server | Mac CPU | Mac GPU | GPU prema serveru | GPU prema Mac CPU-u |
| ------- | ---------------------------- | -----: | ------: | ------: | ----------------: | ------------------: |
| general | graffiti-painter-1016x1206   |   11,1 |    10,5 |     1,9 |              5,8× |                5,5× |
| general | graffiti-weathered-1124x1396 |   13,2 |    12,4 |     2,4 |              5,6× |                5,2× |
| x4plus  | graffiti-painter-1016x1206   |   94,0 |   183,3 |    10,9 |              8,6× |               16,8× |
| x4plus  | graffiti-weathered-1124x1396 |  100,2 |   308,7 |    12,7 |              7,9× |               24,2× |
| swinir  | graffiti-painter-1016x1206   |  170,6 |   164,2 |    32,0 |              5,3× |                5,1× |
| swinir  | graffiti-weathered-1124x1396 |  188,9 |   196,8 |    36,6 |              5,2× |                5,4× |

### Cele fotografije: najveća memorija (MB)

| Model   | Fotografija                  | Server | Mac CPU | Mac GPU |
| ------- | ---------------------------- | -----: | ------: | ------: |
| general | graffiti-painter-1016x1206   |    313 |     293 |     419 |
| general | graffiti-weathered-1124x1396 |    351 |     315 |     427 |
| x4plus  | graffiti-painter-1016x1206   |   2108 |    1819 |    1573 |
| x4plus  | graffiti-weathered-1124x1396 |   2113 |    1836 |    1584 |
| swinir  | graffiti-painter-1016x1206   |   2054 |    1783 |    6047 |
| swinir  | graffiti-weathered-1124x1396 |   2058 |    1822 |    6089 |

### Mac GPU: jedan ili dva procesa istovremeno (fotografija 1016×1206)

| Model   | Procesa | Fotografija na sat | Memorija po procesu (MB) |
| ------- | ------: | -----------------: | -----------------------: |
| general |       1 |               4169 |                      418 |
| general |       2 |               5377 |                      431 |
| x4plus  |       1 |                396 |                     1633 |
| x4plus  |       2 |                427 |                     1587 |
| swinir  |       1 |                178 |                     5976 |
| swinir  |       2 |                185 |                     6027 |

### Da li Mac daje istu sliku kao server

| Model   | Fotografija                  | Mac GPU: najveća razlika | različitih vrednosti | Mac CPU: najveća razlika |
| ------- | ---------------------------- | -----------------------: | -------------------: | -----------------------: |
| general | graffiti-painter-1016x1206   |                        1 |               0,002% |                        1 |
| general | graffiti-weathered-1124x1396 |                        1 |               0,002% |                        1 |
| x4plus  | graffiti-painter-1016x1206   |                        1 |               0,016% |                        1 |
| x4plus  | graffiti-weathered-1124x1396 |                        1 |               0,016% |                        1 |
| swinir  | graffiti-painter-1016x1206   |                        1 |               0,004% |                        1 |
| swinir  | graffiti-weathered-1124x1396 |                        1 |               0,006% |                        1 |

<!-- mac:kraj -->
