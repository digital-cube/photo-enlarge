import { parse } from "node:path";

/** `<originalni-naziv>_<faktor>x_<model>.<format>` */
export const resultName = (photo: string, { scale, model, format }: Record<string, unknown>) =>
  `${parse(photo).name}_${scale}x_${model}.${format}`;

/** Znakovi koje Windows ne prihvata u nazivu fajla; `/` i `\` bi u ZIP-u napravili foldere. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: baš kontrolni znakovi se izbacuju
const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f]/g;

/**
 * Nazivi za jedan folder: isti naziv dobija nastavak ` (2)`, ` (3)`… Velika i mala slova se ne
 * razlikuju, jer ih ne razlikuju ni Windows ni macOS.
 */
export function uniqueNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((given) => {
    const { name, ext } = parse(given.replace(FORBIDDEN, "_").normalize("NFC"));
    let unique = `${name}${ext}`;
    for (let n = 2; used.has(unique.toLowerCase()); n++) unique = `${name} (${n})${ext}`;
    used.add(unique.toLowerCase());
    return unique;
  });
}
