import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test } from "vitest";
import { complete, type Values } from "../src/params/schema.ts";
import { Presets } from "../src/presets/Presets.tsx";
import { renderApp, schema } from "./harness.tsx";

afterEach(cleanup);

interface Stored {
  name: string;
  params: Values;
}

/** Kolekcija `presets` u memoriji, preko istih poziva koje prima servis. */
function fakeServer(initial: Record<string, Stored>) {
  const stored = new Map(Object.entries(initial));
  const row = (id: string) => ({ ...stored.get(id), __meta: { id, version: 1 } });
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const action = String(url).split("/udc/")[1];
    const request = JSON.parse(String(init?.body));
    const answer = (result: object, ok = true) =>
      Response.json({ kind: `udc.${action}.${ok ? "ok" : "err"}`, id: "", payload: result });
    if (action === "list") {
      const rows = [...stored.keys()].map(row);
      return answer({ rows, next_cursor: null, total: rows.length });
    }
    if (action === "mutate") {
      const id = request.id ?? `novo-${stored.size}`;
      const before = row(id);
      if (request.op === "delete") stored.delete(id);
      else stored.set(id, { ...(stored.get(id) as Stored), ...request.row });
      return answer({ row: request.op === "delete" ? before : row(id) });
    }
    return answer({ code: "unsupported_op", message: action }, false);
  };
  return { stored, fetch: fetch as typeof globalThis.fetch };
}

function Host({ report }: { report: (values: Values) => void }) {
  const [state, setState] = useState<{ values: Values; id: string | null }>({
    values: complete(schema, {}),
    id: null,
  });
  report(state.values);
  const edit = () => setState({ ...state, values: { ...state.values, scale: 3 } });
  return (
    <>
      <button type="button" onClick={edit}>
        izmeni
      </button>
      <Presets
        schema={schema}
        values={state.values}
        selected={state.id}
        onLoad={(values, id) => setState({ values, id })}
      />
    </>
  );
}

function show(initial: Record<string, Stored>) {
  const server = fakeServer(initial);
  let latest: Values = {};
  const report = (values: Values) => {
    latest = values;
  };
  renderApp(<Host report={report} />, server.fetch);
  return { ...server, values: () => latest };
}

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const picker = () => screen.getByRole<HTMLSelectElement>("combobox");
const type = (text: string) =>
  fireEvent.change(screen.getByRole("textbox", { name: "Naziv" }), { target: { value: text } });
async function load(name: string) {
  const option = await screen.findByRole<HTMLOptionElement>("option", { name });
  fireEvent.change(picker(), { target: { value: option.value } });
}
const print = { p1: { name: "Za štampu", params: { scale: 2, ukinut: true } } };

test("učitavanje, izmena i vraćanje podrazumevanog", async () => {
  const { values } = show(print);
  await load("Za štampu");
  // Šta podešavanje nema dobija podrazumevanu vrednost; nepostojeći parametar otpada.
  expect(values()).toEqual({ model: "general", scale: 2, denoise: 0.5, tile: 256 });
  expect(screen.queryByText(/Izmenjeno/)).toBeNull();

  click("izmeni");
  expect(screen.getByText("Izmenjeno u odnosu na „Za štampu”.")).toBeTruthy();
  click("Vrati podrazumevano");
  expect(values().scale).toBe(4);
  expect(picker().value).toBe("");
});

test("čuvanje pod novim nazivom", async () => {
  const { stored } = show({});
  click("izmeni");
  click("Sačuvaj");
  type("  Plakat ");
  fireEvent.submit(screen.getByRole("textbox", { name: "Naziv" }));
  await waitFor(() => expect(picker().selectedOptions[0]?.textContent).toBe("Plakat"));
  expect([...stored.values()]).toEqual([
    { name: "Plakat", params: { model: "general", scale: 3, denoise: 0.5, tile: 256 } },
  ]);
});

test("postojeći naziv se zamenjuje tek posle upozorenja", async () => {
  const { stored } = show(print);
  await load("Za štampu");
  click("izmeni");
  click("Sačuvaj");
  expect(screen.getByText(/postoji i biće zamenjeno/)).toBeTruthy();
  click("Zameni");
  await waitFor(() => expect(stored.get("p1")?.params.scale).toBe(3));
  expect(stored.size).toBe(1);
});

test("preimenovanje ne prihvata zauzet naziv", async () => {
  const { stored } = show({ ...print, p2: { name: "Plakat", params: {} } });
  await load("Za štampu");
  click("Preimenuj");
  const confirm = () => screen.getByRole<HTMLButtonElement>("button", { name: "Preimenuj" });
  type("Plakat");
  expect(screen.getByText("Podešavanje sa ovim nazivom već postoji.")).toBeTruthy();
  expect(confirm().disabled).toBe(true);
  type("Za novine");
  fireEvent.click(confirm());
  await waitFor(() => expect(stored.get("p1")?.name).toBe("Za novine"));
});

test("brisanje traži potvrdu", async () => {
  const { stored } = show(print);
  await load("Za štampu");
  click("Obriši");
  expect(screen.getByRole("alertdialog").textContent).toContain(
    "Obrisati podešavanje „Za štampu”?",
  );
  expect(stored.size).toBe(1);
  click("Obriši");
  await waitFor(() => expect(stored.size).toBe(0));
});
