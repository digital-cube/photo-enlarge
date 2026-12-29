# Modeli

`make models` preuzima zvanične PyTorch težine, proverava im sha256 zbir i pretvara ih u ONNX u `processor/models/` (nije u git-u). Posle konverzije poredi ONNX sa PyTorch-om i prekida ako se razlikuju više od 0,001. Adrese i zbirovi su u `tools/convert_models.py`.

Gotovi ONNX fajlovi koji kruže internetom nisu korišćeni, jer im se ne zna tačno poreklo.

| Model     | Mreža                             | Izvor                                                                                                                                            | Licenca      |     ONNX |
| --------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ | -------: |
| `general` | SRVGGNetCompact, dva skupa težina | [Real-ESRGAN v0.2.5.0](https://github.com/xinntao/Real-ESRGAN/releases/tag/v0.2.5.0): `realesr-general-x4v3.pth`, `realesr-general-wdn-x4v3.pth` | BSD-3-Clause | 2 × 5 MB |
| `x4plus`  | RRDBNet                           | [Real-ESRGAN v0.1.0](https://github.com/xinntao/Real-ESRGAN/releases/tag/v0.1.0): `RealESRGAN_x4plus.pth`                                        | BSD-3-Clause |    67 MB |
| `swinir`  | SwinIR-M, transformer             | [SwinIR v0.0](https://github.com/JingyunLiang/SwinIR/releases/tag/v0.0): `003_realSR_BSRGAN_DFO_s64w8_SwinIR-M_x4_GAN.pth`                       | Apache-2.0   |    52 MB |
| `lanczos` | bez modela                        | računa procesor                                                                                                                                  | —            |        — |

Licence se odnose na repozitorijume u kojima su težine objavljene.

- **Uklanjanje šuma.** `general` ima dva skupa težina: jedan jako uklanja šum, drugi ga čuva. Parametar `denoise` meša težine pre učitavanja, kao u izvornom projektu. Ostali modeli nemaju takvo podešavanje.
- **SwinIR.** Izvorni kod pravi masku pažnje za jednu veličinu ulaza. Konverzija je računa iz stvarne veličine, pa pločica može biti bilo koji umnožak broja 8. Podela na prozore i pažnja su napisane tako da ceo model radi i na CoreML-u ([docs/mac.md](../docs/mac.md)); rezultat je isti.
- **PyTorch** se koristi samo za konverziju, u privremenom okruženju koje pravi `uv`.
