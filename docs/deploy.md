# Javni servis

Aplikacija je na https://enlarge-photo.digitalcube.work, na mašini `igor-test-max`. Pristup traži lozinku.

**Hitno skidanje sa interneta:** `make site-off`. Adresa odmah pokazuje „coming soon", a servis nastavlja da radi samo na `127.0.0.1`. Da stane i on: `systemctl --user stop photo-enlarge`. Aplikaciju vraća `make nginx-install`.

## Postavljanje nove verzije

```bash
make deploy
```

Komanda se pokreće iz bilo kog checkout-a i postavlja njegov poslednji commit; nekomitovane izmene odbija. Redom:

1. kopira commit u nov folder izdanja, tamo gradi web i pravi Python okruženje, pa uklanja razvojne pakete;
2. prebacuje vezu `current` na to izdanje, osvežava systemd jedinice i ponovo pokreće servis;
3. čeka da odgovore web i API. Ako ne odgovore za oko minut, vraća prethodno izdanje.

Obrade koje su u toku pri restartu vraćaju se u red i kreću ispočetka. Migracije baze se ne vraćaju, pa izmena tabele mora da radi i sa prethodnim izdanjem.

Ručno vraćanje na starije izdanje (čuvaju se poslednja tri):

```bash
ls ~/.local/share/photo-enlarge/releases
ln -sfn ~/.local/share/photo-enlarge/releases/<izdanje> ~/.local/share/photo-enlarge/current
make service-restart
```

## Komande

| Komanda                | Šta radi                                                              |
| ---------------------- | --------------------------------------------------------------------- |
| `make build`           | gradi web i priprema sve što servisu treba; `make deploy` je sam zove |
| `make service-install` | ponovo instalira systemd jedinice iz repoa i pokreće servis           |
| `make service-restart` | ponovo pokreće servis                                                 |
| `make service-status`  | stanje servisa i baze                                                 |
| `make service-logs`    | prati log servisa                                                     |
| `make nginx-install`   | instalira nginx fajl sa lozinkom i proverava da bez nje stiže 401     |
| `make site-password`   | pravi novu lozinku; stara odmah prestaje da važi                      |
| `make site-off`        | vraća „coming soon"                                                   |

## Gde je šta

| Šta                       | Gde                                                                          |
| ------------------------- | ---------------------------------------------------------------------------- |
| izdanja i `current`       | `~/.local/share/photo-enlarge/`                                              |
| fotografije i rezultati   | `~/.local/share/photo-enlarge/storage`                                       |
| baza                      | podman volume `photo-enlarge-live-pgdata`, kontejner `photo-enlarge-live-db` |
| podešavanja               | `~/.config/photo-enlarge/env`                                                |
| lozinka sajta             | `~/.config/photo-enlarge/site-password`, korisničko ime je `photo`           |
| log servisa i baze        | `make service-logs`; baza: `journalctl --user -u photo-enlarge-db`           |
| nginx logovi              | `/var/log/nginx/enlarge-photo.digitalcube.work.{access,error}.log`           |
| nginx fajl i stare kopije | `/etc/nginx/sites-available/enlarge-photo.digitalcube.work*`                 |

## Zašto ovako

- **Folder izdanja, a ne checkout.** Sesije menjaju checkout dok rade, a izdanje se posle gradnje ne menja. Servis zato uvek radi tačno jedan poznat commit, a prethodni je spreman za vraćanje.
- **Zasebna baza i fajlovi.** Na jednoj bazi sme da radi samo jedan servis, pa javni ne deli bazu sa `make run`. Fotografije iz razvoja se na javnoj adresi ne vide.
- **Dve systemd jedinice** (`deploy/systemd/`): baza, pa servis. Obe se same podižu posle pada i posle restarta mašine, jer je za korisnika uključen `linger`.
- **Port 4400** je upisan i u nginx fajl i u podešavanja; menja se na oba mesta.
- **Lozinku proverava nginx i ne prosleđuje je servisu.** Servis zahtevu sa zaglavljem `Authorization` ne dodaje svoje ključeve za `/vola` i `/memento`.
- **Slanje fotografija** ide u delovima od 1 MB, pa ograničenje od 50 MB po zahtevu ne ograničava veličinu fotografije. Isto toliko približno propušta i ivični server.

Nginx fajl je ranije održavan u admin repou (`scripts/h3/nginx/enlarge-photo.igor-test-max.conf`). Instalacija odande bi vratila „coming soon"; važeća verzija je u `deploy/nginx/`.
