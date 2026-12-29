import { applies, isNumeric, type Param, type Schema } from "../params/schema.ts";
import type { Job } from "./jobs.ts";

/** Vrednost parametra kako je čovek čita. */
export function paramText(param: Param, value: unknown, number: (value: number) => string): string {
  if (isNumeric(param) && typeof value === "number") return number(value);
  return param.options?.find((option) => option.value === value)?.title ?? String(value);
}

/**
 * Kratak naziv obrade: model, uvećanje i samo ono što odstupa od podrazumevanog, npr.
 * „Opšti, brz · 4× · Uklanjanje šuma 0”.
 */
export function jobName(schema: Schema, { params }: Job, number: (value: number) => string) {
  const parts = schema.params.flatMap((param) => {
    const value = params[param.name];
    if (value === undefined || !applies(param, params)) return [];
    const text = paramText(param, value, number);
    if (param.name === "model") return [text];
    if (param.name === "scale") return [`${text}×`];
    return value === param.default ? [] : [`${param.title} ${text}`];
  });
  return parts.join(" · ");
}
