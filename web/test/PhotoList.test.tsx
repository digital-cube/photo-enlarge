import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PhotoList } from "../src/photos/PhotoList.tsx";
import { fakeServer } from "./fakeServer.ts";
import { photo, renderApp } from "./harness.tsx";

// jsdom ga nema, a kartice njime učitavaju sledeću stranu.
class NoObserver {
  observe() {}
  disconnect() {}
}
beforeEach(() => vi.stubGlobal("IntersectionObserver", NoObserver));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const names = Array.from({ length: 6 }, (_, i) => `slika-${i + 1}.png`);

const actions = {
  "photos.archive": () => ({ url: null, files: 0, missing: 1 }),
  "photos.remove": () => ({}),
};
let selected: string[] = [];
const onEnlarge = vi.fn();

function Host() {
  const [selection, setSelection] = useState<string[]>([]);
  selected = selection.toSorted();
  return (
    <PhotoList
      selection={selection}
      onSelection={setSelection}
      onOpen={() => {}}
      onEnlarge={onEnlarge}
    />
  );
}

async function show(search = "") {
  window.history.replaceState(null, "", `/?sort=name${search}`);
  const photos = names.map((name, i) => photo(`p${i + 1}`, name));
  const { calls, fetch } = fakeServer({ photos }, actions);
  renderApp(<Host />, fetch);
  await screen.findByRole("checkbox", { name: "Izaberi slika-3.png" });
  return calls;
}

const box = (n: number) => screen.getByRole("checkbox", { name: `Izaberi slika-${n}.png` });
const bar = () => within(screen.getByTestId("bulk-bar"));

test("pojedinačni izbor, pa opseg sa Shift", async () => {
  await show();
  expect(screen.queryByTestId("bulk-bar")).toBeNull();
  fireEvent.click(box(2));
  expect(selected).toEqual(["p2"]);
  fireEvent.click(box(5), { shiftKey: true });
  expect(selected).toEqual(["p2", "p3", "p4", "p5"]);
  fireEvent.click(box(3));
  expect(selected).toEqual(["p2", "p4", "p5"]);
  fireEvent.click(bar().getByRole("button", { name: "Uvećaj izabrane" }));
  await waitFor(() => expect(onEnlarge).toHaveBeenCalledOnce());
});

test("„izaberi sve” poštuje pretragu", async () => {
  await show("&q=slika-3");
  expect(screen.queryByText("slika-1.png")).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "Izaberi sve (1)" }));
  await waitFor(() => expect(selected).toEqual(["p3"]));
});

test("„izaberi sve” dopunjuje pojedinačni izbor", async () => {
  await show();
  fireEvent.click(box(4));
  fireEvent.click(screen.getByRole("button", { name: "Izaberi sve (6)" }));
  await waitFor(() => expect(selected).toEqual(["p1", "p2", "p3", "p4", "p5", "p6"]));
});

test("preuzimanje kaže koliko izabranih nema rezultat", async () => {
  const calls = await show();
  fireEvent.click(box(1));
  fireEvent.click(bar().getByRole("button", { name: "Preuzmi rezultate" }));
  expect(await screen.findByText("Izabrane fotografije još nemaju rezultate")).toBeTruthy();
  expect(calls).toEqual([["photos.archive", { photo_ids: ["p1"] }]]);
});

test("brisanje više fotografija traži potvrdu i prazni izbor", async () => {
  const calls = await show();
  fireEvent.click(box(1));
  fireEvent.click(box(2));
  fireEvent.click(bar().getByRole("button", { name: "Obriši" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog.textContent).toContain("Obrisati 2 fotografije?");
  expect(calls).toEqual([]);
  fireEvent.click(within(dialog).getByRole("button", { name: "Obriši izabrane" }));
  await waitFor(() => expect(selected).toEqual([]));
  expect(calls).toEqual([
    ["photos.remove", { id: "p1" }],
    ["photos.remove", { id: "p2" }],
  ]);
});
