import { expect, test } from "vitest";
import {
  type CompareState,
  choose,
  readState,
  resolveVersions,
  withState,
  withVersions,
} from "../src/compare/state.ts";

const initial = readState(new URLSearchParams());

test("pogled se iz adrese vraća isti", () => {
  const state: CompareState = {
    view: { x: 512.25, y: 340.5, scale: 1016 / 300 },
    split: 0.3125,
    stretch: "pixels",
    loupe: true,
    pin: { x: 100.75, y: 7 },
    magnify: 8,
    lens: 300,
  };
  const search = withState(new URLSearchParams("photo=p1&left=original"), state);
  expect(search.get("photo")).toBe("p1");
  const read = readState(new URLSearchParams(search.toString()));
  expect(read.view?.scale).toBeCloseTo(1016 / 300, 6);
  expect({ ...read, view: null }).toEqual({ ...state, view: null });
  expect(read.view).toMatchObject({ x: 512.25, y: 340.5 });
});

test("podrazumevano se ne upisuje, a vraćanje na podrazumevano briše staro", () => {
  const search = new URLSearchParams("photo=p1&at=1,2,3&split=0.2&loupe=on");
  expect(withState(search, initial).toString()).toBe("photo=p1");
  expect(withState(search, { ...initial, loupe: true }).get("loupe")).toBe("on");
});

test("neispravna adresa daje podrazumevani pogled", () => {
  const search = new URLSearchParams("at=1,x,3&split=9&magnify=5&lens=9999&stretch=?");
  expect(readState(search)).toEqual({ ...initial, split: 1, lens: 360 });
});

test("šta se poredi: traženo, inače original i najnovija obrada", () => {
  const jobs = ["new", "old"];
  const asked = (left: string | null, right: string | null) =>
    resolveVersions({ left, right }, jobs);
  expect(asked(null, null)).toEqual({ left: "original", right: "new" });
  expect(asked("old", "new")).toEqual({ left: "old", right: "new" });
  expect(asked("new", "original")).toEqual({ left: "new", right: "original" });
  expect(asked("original", "obrisana")).toEqual({ left: "original", right: "new" });
  expect(asked("new", "new")).toEqual({ left: "new", right: "old" });
  expect(resolveVersions({ left: "new", right: null }, ["new"])).toEqual({
    left: "new",
    right: "original",
  });
  expect(resolveVersions({ left: null, right: "obrisana" }, [])).toBeNull();
});

test("ista slika na obe strane zamenjuje strane", () => {
  const shown = { left: "original", right: "a" };
  expect(choose(shown, "right", "b")).toEqual({ left: "original", right: "b" });
  expect(choose(shown, "left", "a")).toEqual({ left: "a", right: "original" });
  expect(withVersions(new URLSearchParams("photo=p"), shown).toString()).toBe(
    "photo=p&left=original&right=a",
  );
});
