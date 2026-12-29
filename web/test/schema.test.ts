import { expect, test } from "vitest";
import { complete, outputSize, problemOf } from "../src/params/schema.ts";
import { schema } from "./harness.tsx";

const named = (name: string) => {
  const found = schema.params.find((param) => param.name === name);
  if (!found) throw new Error(name);
  return found;
};

test("izlazne dimenzije se zaokružuju kao u procesoru", () => {
  expect(outputSize({ width: 1016, height: 1206 }, 4)).toEqual({ width: 4064, height: 4824 });
  // round(1522.5) je u Python-u 1522, a round(1523.5) je 1524.
  expect(outputSize({ width: 3045, height: 3047 }, 0.5)).toEqual({ width: 1522, height: 1524 });
  expect(outputSize({ width: 10, height: 10 }, null)).toBeNull();
});

test("nedostajuće vrednosti su podrazumevane, a izbačeni parametri se preskaču", () => {
  expect(complete(schema, { scale: 2, ukinut: 1 })).toEqual({
    model: "general",
    scale: 2,
    denoise: 0.5,
    tile: 256,
  });
});

test("provera vrednosti prati pravila procesora", () => {
  expect(problemOf(named("scale"), 2.5)).toBeNull();
  expect(problemOf(named("scale"), null)?.term).toBe("INVALID_NUMBER");
  expect(problemOf(named("scale"), 9)).toEqual({ term: "INVALID_RANGE", vars: { min: 1, max: 8 } });
  expect(problemOf(named("tile"), 100.5)?.term).toBe("INVALID_INTEGER");
  expect(problemOf(named("tile"), 100)?.term).toBe("INVALID_STEP");
});
