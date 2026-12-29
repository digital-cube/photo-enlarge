import { expect, test } from "vitest";
import { jobName } from "../src/jobs/describe.ts";
import { job, schema } from "./harness.tsx";

test("naziv obrade: model, uvećanje i ono što je promenjeno", () => {
  const name = (params: Record<string, unknown>) => jobName(schema, job({ params }), String);
  expect(name({ model: "general", scale: 4, denoise: 0.5, tile: 256 })).toBe("Opšti, brz · 4×");
  expect(name({ model: "general", scale: 2, denoise: 0, tile: 512 })).toBe(
    "Opšti, brz · 2× · Uklanjanje šuma 0 · Veličina pločice 512",
  );
  // Šum uz ovaj model nema dejstva, pa ga nema ni u nazivu.
  expect(name({ model: "swinir", scale: 4, denoise: 0 })).toBe("Transformer · 4×");
});
