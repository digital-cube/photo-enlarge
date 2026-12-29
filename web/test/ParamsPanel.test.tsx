import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test } from "vitest";
import { ParamsPanel } from "../src/params/ParamsPanel.tsx";
import { complete, type Param, type Schema, type Values } from "../src/params/schema.ts";
import { renderApp, schema } from "./harness.tsx";

afterEach(cleanup);

function Host({ schema, report }: { schema: Schema; report: (values: Values) => void }) {
  const [values, setValues] = useState(complete(schema, {}));
  report(values);
  return <ParamsPanel schema={schema} values={values} onChange={setValues} />;
}

/** Panel sa stanjem, kao na ekranu; vraća poslednje vrednosti. */
function show(shown: Schema) {
  let latest: Values = {};
  const report = (values: Values) => {
    latest = values;
  };
  renderApp(<Host schema={shown} report={report} />);
  return () => latest;
}

const withParam = (param: Param): Schema => ({ ...schema, params: [...schema.params, param] });
const field = (name: string) =>
  document.querySelector<HTMLElement>(`[data-param="${name}"]`) as HTMLElement;

test("svaki parametar iz šeme ima kontrolu, početnu vrednost i opis", () => {
  const values = show(schema);
  expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Model" }).value).toBe("general");
  expect(screen.getByRole<HTMLInputElement>("slider", { name: "Uvećanje" }).value).toBe("4");
  expect(within(field("scale")).getByText("Opis: scale")).toBeTruthy();

  fireEvent.change(screen.getByRole("slider", { name: "Uvećanje" }), { target: { value: "2.5" } });
  expect(values().scale).toBe(2.5);
  expect(screen.getByRole<HTMLInputElement>("spinbutton", { name: "Uvećanje" }).value).toBe("2.5");
});

test("napredni parametri su u sklopljenom delu", () => {
  show(schema);
  const advanced = field("tile").closest("details");
  expect(advanced?.open).toBe(false);
  expect(field("scale").closest("details")).toBeNull();
});

test("nov parametar u šemi se pojavljuje bez izmene koda", () => {
  const values = show(
    withParam({
      name: "grain",
      type: "number",
      title: "Zrno",
      description: "Vraća zrno filma.",
      default: 0.1,
      minimum: 0,
      maximum: 1,
      step: 0.1,
    }),
  );
  expect(screen.getByText("Vraća zrno filma.")).toBeTruthy();
  fireEvent.change(screen.getByRole("slider", { name: "Zrno" }), { target: { value: "0.7" } });
  expect(values().grain).toBe(0.7);
});

test("i nepoznat tip parametra dobija polje", () => {
  const extra = { title: "Beleška", description: "Slobodan tekst." };
  const values = show(withParam({ name: "note", type: "regex", default: "a", ...extra }));
  fireEvent.change(screen.getByRole("textbox", { name: "Beleška" }), { target: { value: "b" } });
  expect(values().note).toBe("b");
});

test("loša vrednost se objašnjava, a prazno polje nije nula", () => {
  const values = show(schema);
  const scale = screen.getByRole("spinbutton", { name: "Uvećanje" });
  fireEvent.change(scale, { target: { value: "9" } });
  expect(screen.getByRole("alert").textContent).toBe("Dozvoljeno je od 1 do 8.");
  fireEvent.change(scale, { target: { value: "" } });
  expect(values().scale).toBeNull();
  expect(screen.getByRole("alert").textContent).toBe("Upišite broj.");
});

test("izbor modela: opis, da li je preuzet, i parametri bez dejstva", () => {
  show(schema);
  expect(field("denoise").dataset.active).toBe("true");
  fireEvent.change(screen.getByRole("combobox", { name: "Model" }), {
    target: { value: "swinir" },
  });
  expect(screen.getByText("Veliki model.")).toBeTruthy();
  expect(screen.getByText(/Model nije preuzet/)).toBeTruthy();
  expect(field("denoise").dataset.active).toBe("false");
  expect(screen.getByText("Sada nema dejstva. Važi uz: Model – Opšti, brz.")).toBeTruthy();
});
