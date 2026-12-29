# processor

Program koji uvećava jednu fotografiju modelom za super-rezoluciju: Python 3.12 i ONNX Runtime, bez veze sa servisom. Servis ga pokreće kao zaseban proces (`server/src/jobs/processor.ts`).

```bash
make models     # iz korena: preuzmi modele (samo prvi put)
cd processor
uv run enlarge run ../samples/graffiti-painter-1016x1206.webp /tmp/izlaz.png --scale 2
uv run enlarge describe
```

`uv` sam uzima Python 3.12 i pakete iz `uv.lock`, pa sistemski Python nije bitan. Modeli i licence su u [MODELS.md](MODELS.md), brzina i memorija u [docs/benchmarks.md](../docs/benchmarks.md).

## `enlarge run <ulaz> <izlaz>`

Ulaz je JPEG, PNG ili WebP. Svaki parametar iz šeme je i opcija (`--model`, `--scale`, `--denoise`…); spisak daje `enlarge run --help`.

| Opcija                       | Značenje                                                                                       |
| ---------------------------- | ---------------------------------------------------------------------------------------------- |
| `--params-json <fajl\|->`    | parametri kao JSON objekat, iz fajla ili sa standardnog ulaza; pojedinačna opcija ima prednost |
| `--progress-json`            | napredak, rezultat i greške kao JSON redovi na standardnom izlazu                              |
| `--device auto\|cpu\|coreml` | `auto` bira CoreML ako postoji, inače procesor. CoreML još nije isproban                       |

- Kada `format` nije zadat, određuje ga nastavak izlaznog fajla; za nepoznat nastavak je PNG.
- Izlaz se pojavljuje tek kad je ceo upisan. Prekid (`SIGTERM`) ne ostavlja ni izlaz ni privremene fajlove; izlazni kod je 143. Prekid čeka kraj tekuće pločice.
- Modeli se traže u `processor/models/`, ili u folderu iz `ENLARGE_MODELS_DIR`.
- Međurezultat ide u `TMPDIR` (podrazumevano `/tmp`) i velik je koliko nekompresovana izlazna slika.

## Ugovor sa servisom

### Šema: `enlarge describe`

```jsonc
{
  "schemaVersion": 1,
  "models": [
    {
      "id": "general",
      "title": "Opšti, brz",
      "description": "…",
      "license": "BSD-3-Clause", // null za klasično uvećanje
      "nativeScale": 4,
      "installed": true // da li su fajlovi modela preuzeti
    }
  ],
  "params": [
    {
      "name": "denoise", // ključ u --params-json
      "type": "number", // number | integer | enum
      "title": "Uklanjanje šuma",
      "description": "…",
      "default": 0.5,
      "minimum": 0,
      "maximum": 1,
      "step": 0.05, // za number i integer
      "advanced": false, // true: skloniti u napredna podešavanja
      "appliesTo": { "param": "model", "values": ["general"] } // nema ga ako uvek važi
    },
    {
      "name": "format",
      "type": "enum",
      "options": [{ "value": "png", "title": "PNG" }] // umesto minimum, maximum i step
      // …
    }
  ]
}
```

- `appliesTo` znači da parametar ima dejstvo samo uz navedene vrednosti drugog parametra. U ostalim slučajevima vrednost se proverava, ali se ne koristi, pa panel sme uvek da pošalje sve.
- Za `integer` vrednost mora biti umnožak koraka; za `number` je `step` samo predlog za klizač.
- `overlap` sme biti najviše pola `tile`; to šema ne iskazuje, ali se proverava.
- Nepoznat parametar je greška. `schemaVersion` se povećava kada izmena nije spojiva unazad.

### Redovi: `--progress-json`

```jsonc
{"type": "progress", "phase": "upscale", "tilesDone": 3, "tilesTotal": 30, "percent": 9.5}
{"type": "result", "output": "/tmp/izlaz.png", "width": 2032, "height": 2412, "inputWidth": 1016, "inputHeight": 1206, "bytes": 11300000, "durationSeconds": 12.1, "peakMemoryBytes": 345000000, "threads": 16, "provider": "cpu", "params": { /* sve vrednosti */ }}
{"type": "error", "code": "invalid_params", "message": "Parametar „scale” mora biti između 1 i 8."}
```

`phase` je redom `load`, `upscale`, `encode`. Poslednji red je uvek `result` (izlazni kod 0) ili `error` (izlazni kod nije 0), osim kod prekida i pogrešno napisane komande.

| `code`             | Kada                                                                        |
| ------------------ | --------------------------------------------------------------------------- |
| `invalid_params`   | nepoznat parametar, vrednost van opsega, nečitljiv JSON                     |
| `input`            | ulaz ne postoji, oštećen je ili nije podržan format                         |
| `output`           | izlaz ne može da se upiše                                                   |
| `output_too_large` | rezultat prelazi granicu formata (WebP 16383, JPEG 65535 piksela po strani) |
| `model_missing`    | model nije preuzet                                                          |
| `device`           | traženi uređaj ne postoji                                                   |
| `internal`         | sve ostalo                                                                  |

## Kako radi

1. **Pločice** (`tiles.py`). Slika se deli na kvadrate sa preklopom. Ivica svake pločice se odbacuje, jer model tamo nema kontekst, a u ostatku preklopa pločice se postepeno smenjuju.
2. **Uvećanje** (`engine.py`). Modeli uvek daju 4×; svaka pločica se zatim Lanczos-om svodi na traženu veličinu i, ako je `blend` manji od 1, meša sa klasičnim uvećanjem. Iznad 4× ostatak je klasično uvećanje.
3. **Upis** (`image.py`). Gotovi redovi idu na disk, a libvips ih odatle čita, izoštrava i kompresuje.

U memoriji je zato samo jedan red pločica: potrošnja zavisi od modela, veličine pločice i, slabo, od širine slike. Izuzetak je **WebP izlaz**, čiji koder drži celu sliku u memoriji; za vrlo velike slike bolji je PNG ili JPEG.

Slika:

- EXIF orijentacija se primenjuje na piksele, a ICC profil prenosi nepromenjen. Ostali EXIF podaci (datum, lokacija) se ne prenose.
- Providnost se uvećava Lanczos-om, a model vidi samo boju. JPEG nema providnost, pa podloga postaje bela.
- Siva slika ostaje siva. CMYK i 16-bitni ulaz se svode na 8-bitni sRGB.

ONNX Runtime na Linux-u podrazumevano šalje telemetriju Microsoft-u. Procesor je isključuje pre učitavanja (`ORT_DISABLE_TELEMETRY`).

## Razvoj

`make check` iz korena pokreće i `ruff` i `pytest` za ovaj folder. Novi parametar se dodaje samo u `params.py`: odatle nastaju šema, opcije komande i provera. Novi model ide u `models.py` i `tools/convert_models.py`.

`tools/compare.py` pravi uporedne isečke 1:1 od slika koje ostavi `make bench`.
