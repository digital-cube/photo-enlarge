import { cleanup, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { AddProgress } from "../src/photos/AddProgress.tsx";
import { droppedFiles } from "../src/photos/pickFiles.ts";
import type { AddItem } from "../src/photos/useAddPhotos.ts";
import { renderApp } from "./harness.tsx";

afterEach(cleanup);

const file = (name: string) => ({
  isFile: true,
  isDirectory: false,
  file: (done: (file: File) => void) => done(new File([], name)),
});
/** Kao u pregledaču: `readEntries` vraća deo po deo, pa prazno. */
const folder = (parts: object[][]) => ({
  isFile: false,
  isDirectory: true,
  createReader: () => {
    const left = [...parts];
    return { readEntries: (done: (entries: object[]) => void) => done(left.shift() ?? []) };
  },
});
const transfer = (entries: object[]) =>
  ({
    items: entries.map((entry) => ({ webkitGetAsEntry: () => entry })),
    files: [],
  }) as unknown as DataTransfer;

test("prevučen folder daje sve fajlove, i iz podfoldera", async () => {
  const inner = folder([[file("c.png")]]);
  const files = await droppedFiles(
    transfer([file("a.png"), folder([[file("b.png")], [inner], [file("d.png")]])]),
  );
  expect(files.map(({ name }) => name)).toEqual(["a.png", "b.png", "c.png", "d.png"]);
});

const item = (id: number, rest: Partial<AddItem>): AddItem => ({
  id,
  name: `slika-${id}.png`,
  status: "done",
  percent: 100,
  reason: null,
  photoId: null,
  ...rest,
});
const show = (items: AddItem[]) =>
  renderApp(
    <AddProgress items={items} onCancel={() => {}} onClose={() => {}} onEnlarge={() => {}} />,
  );

test("slanje: napredak po fajlu", () => {
  show([item(1, { photoId: "p1" }), item(2, { status: "sending", percent: 30 })]);
  expect(screen.getByRole("status").textContent).toBe("Dodavanje: 1 / 2");
  expect(
    screen.getByRole("progressbar", { name: "slika-2.png" }).getAttribute("aria-valuenow"),
  ).toBe("30");
  expect(screen.getByRole("button", { name: "Prekini dodavanje" })).toBeTruthy();
});

test("kraj slanja: ostaje samo preskočeno, sa razlogom", () => {
  show([
    item(1, { photoId: "p1" }),
    item(2, { photoId: "p2" }),
    item(3, { status: "skipped", reason: "podržani su WebP, JPEG i PNG" }),
  ]);
  expect(screen.getByRole("status").textContent).toBe("Dodato: 2 / 3");
  expect(screen.getByText("1 fajl nije dodat")).toBeTruthy();
  expect(screen.queryByText("slika-1.png")).toBeNull();
  expect(screen.getByText("Preskočeno: podržani su WebP, JPEG i PNG")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Uvećaj dodate (2)" })).toBeTruthy();
});
