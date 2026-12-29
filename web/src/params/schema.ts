import { PARAMS_ROUTE } from "@photo-enlarge/server/actions";
import { useQuery } from "@tanstack/react-query";
import type { Term } from "../text/index.ts";

// Oblik odgovora je ugovor procesora: processor/README.md, „Šema: enlarge describe".

export interface Param {
  name: string;
  /** `enum`, `number`, `integer`; za nepoznat tip panel crta obično polje. */
  type: string;
  title: string;
  description: string;
  default: unknown;
  advanced?: boolean;
  minimum?: number;
  maximum?: number;
  step?: number;
  options?: { value: string; title: string }[];
  appliesTo?: { param: string; values: unknown[] };
}

export interface Model {
  id: string;
  title: string;
  description: string;
  installed: boolean;
}

export interface Schema {
  models: Model[];
  params: Param[];
}

export type Values = Record<string, unknown>;

export function useParamsSchema() {
  return useQuery({
    queryKey: ["params-schema"],
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async ({ signal }): Promise<Schema> => {
      const response = await fetch(PARAMS_ROUTE, { signal });
      if (!response.ok) throw new Error(`${PARAMS_ROUTE}: ${response.status}`);
      return response.json();
    },
  });
}

/**
 * Vrednosti svih parametara iz šeme: zadate, a gde ih nema podrazumevane. Parametar koji je
 * procesor u međuvremenu izbacio se preskače, jer bi ga odbio.
 */
export function complete(schema: Schema, given: Values): Values {
  return Object.fromEntries(
    schema.params.map(({ name, default: fallback }) => [name, given[name] ?? fallback]),
  );
}

export const sameValues = (schema: Schema, a: Values, b: Values) =>
  schema.params.every(({ name }) => a[name] === b[name]);

/** Ima li parametar dejstvo uz trenutne vrednosti ostalih. */
export const applies = ({ appliesTo }: Param, values: Values) =>
  !appliesTo || appliesTo.values.includes(values[appliesTo.param]);

export const isNumeric = ({ type }: Param) => type === "number" || type === "integer";

export interface Problem {
  term: Term;
  vars?: Record<string, number>;
}

/** Ista pravila kao u procesoru, da se greška vidi pre pokretanja. Konačnu reč ima procesor. */
export function problemOf(param: Param, value: unknown): Problem | null {
  if (!isNumeric(param)) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) return { term: "INVALID_NUMBER" };
  const { minimum: min, maximum: max, step } = param;
  if (min !== undefined && max !== undefined && (value < min || value > max)) {
    return { term: "INVALID_RANGE", vars: { min, max } };
  }
  if (param.type === "integer") {
    if (!Number.isInteger(value)) return { term: "INVALID_INTEGER" };
    if (step && value % step !== 0) return { term: "INVALID_STEP", vars: { step } };
  }
  return null;
}

/** Dimenzije rezultata, zaokružene kao u procesoru (Python zaokružuje polovinu na paran broj). */
export function outputSize(photo: { width: number; height: number }, scale: unknown) {
  if (typeof scale !== "number" || !(scale > 0)) return null;
  const side = (pixels: number) => {
    const exact = pixels * scale;
    const floor = Math.floor(exact);
    const half = exact - floor === 0.5;
    return Math.max(1, half ? floor + (floor % 2) : Math.round(exact));
  };
  return { width: side(photo.width), height: side(photo.height) };
}
