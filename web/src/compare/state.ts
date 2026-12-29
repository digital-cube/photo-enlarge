import { clamp, type MaybeView, type Point } from "./geometry.ts";

/** `original` ili ID obrade. */
export type VersionId = string;
export const ORIGINAL: VersionId = "original";

export interface Versions {
  left: VersionId;
  right: VersionId;
}

/** Kako se manja slika razvlači na veličinu veće. */
export type Stretch = "smooth" | "pixels";

export const MAGNIFY = [2, 4, 8] as const;
export const LENS = { min: 120, max: 360, step: 20, initial: 220 };

export interface CompareState {
  view: MaybeView;
  /** Položaj klizača, 0–1 širine prikaza. */
  split: number;
  stretch: Stretch;
  loupe: boolean;
  /** Tačka originala na kojoj je lupa zakačena. */
  pin: Point | null;
  magnify: number;
  /** Stranica jednog sočiva, u CSS pikselima. */
  lens: number;
}

/** Ključevi u adresi; brišu se kad se otvori druga fotografija. */
export const COMPARE_KEYS = [
  "left",
  "right",
  "at",
  "split",
  "stretch",
  "loupe",
  "magnify",
  "lens",
] as const;

export const readVersions = (search: URLSearchParams) => ({
  left: search.get("left"),
  right: search.get("right"),
});

export function withVersions(search: URLSearchParams, { left, right }: Versions): URLSearchParams {
  const next = new URLSearchParams(search);
  next.set("left", left);
  next.set("right", right);
  return next;
}

/**
 * Šta se zaista prikazuje: traženo ako postoji, inače original levo i najnovija obrada desno.
 * `jobs` su ID-jevi obrada sa rezultatom, najnovija prva; bez njih nema šta da se poredi.
 */
export function resolveVersions(
  asked: ReturnType<typeof readVersions>,
  jobs: VersionId[],
): Versions | null {
  const known = (id: string | null) => id === ORIGINAL || (id !== null && jobs.includes(id));
  const left = known(asked.left) ? (asked.left as string) : ORIGINAL;
  if (known(asked.right) && asked.right !== left) return { left, right: asked.right as string };
  const right = jobs.find((id) => id !== left) ?? (left === ORIGINAL ? null : ORIGINAL);
  return right === null ? null : { left, right };
}

/** Izbor na jednoj strani. Ista slika sa obe strane nema smisla, pa se tada strane zamene. */
export function choose(versions: Versions, side: keyof Versions, id: VersionId): Versions {
  const other = side === "left" ? "right" : "left";
  const next = { ...versions, [side]: id };
  return versions[other] === id ? { ...next, [other]: versions[side] } : next;
}

/** Neispravna ili izostavljena vrednost daje podrazumevanu. */
export function readState(search: URLSearchParams): CompareState {
  const at = numbers(search.get("at"), 3);
  const pin = numbers(search.get("loupe"), 2);
  const [split = 0.5] = numbers(search.get("split"), 1) ?? [];
  const [magnify = 4] = numbers(search.get("magnify"), 1) ?? [];
  const [lens = LENS.initial] = numbers(search.get("lens"), 1) ?? [];
  return {
    view: at && at[2] > 0 ? { x: at[0], y: at[1], scale: at[2] } : null,
    split: clamp(split, 0, 1),
    stretch: search.get("stretch") === "pixels" ? "pixels" : "smooth",
    loupe: search.has("loupe"),
    pin: pin ? { x: pin[0], y: pin[1] } : null,
    magnify: MAGNIFY.find((option) => option === magnify) ?? 4,
    lens: clamp(lens, LENS.min, LENS.max),
  };
}

/** Upisuje samo ono što odstupa od podrazumevanog, da adresa ostane kratka. */
export function withState(search: URLSearchParams, state: CompareState): URLSearchParams {
  const { view, pin } = state;
  const values: Record<string, string | null> = {
    at: view ? `${round(view.x, 2)},${round(view.y, 2)},${round(view.scale, 7)}` : null,
    split: state.split === 0.5 ? null : String(round(state.split, 4)),
    stretch: state.stretch === "smooth" ? null : state.stretch,
    loupe: state.loupe ? (pin ? `${round(pin.x, 2)},${round(pin.y, 2)}` : "on") : null,
    magnify: state.magnify === 4 ? null : String(state.magnify),
    lens: state.lens === LENS.initial ? null : String(state.lens),
  };
  const next = new URLSearchParams(search);
  for (const [key, value] of Object.entries(values)) {
    if (value === null) next.delete(key);
    else next.set(key, value);
  }
  return next;
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));

type Tuple<N extends 1 | 2 | 3> = N extends 1
  ? [number]
  : N extends 2
    ? [number, number]
    : [number, number, number];

function numbers<N extends 1 | 2 | 3>(text: string | null, count: N): Tuple<N> | null {
  if (!text) return null;
  const values = text.split(",").map(Number);
  return values.length === count && values.every(Number.isFinite) ? (values as Tuple<N>) : null;
}
