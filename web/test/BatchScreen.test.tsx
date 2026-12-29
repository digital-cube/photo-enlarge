import type { BatchState } from "@photo-enlarge/server/actions";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BatchScreen } from "../src/batches/BatchScreen.tsx";
import { outcomeOf, roughDuration } from "../src/batches/batches.ts";
import { RunScreen } from "../src/batches/RunScreen.tsx";
import type { Job } from "../src/jobs/jobs.ts";
import { fakeServer } from "./fakeServer.ts";
import { job, photo, renderApp } from "./harness.tsx";

const photos = [photo("p1", "a.png"), photo("p2", "b.png"), photo("p3", "c.png")];
let server: ReturnType<typeof fakeServer>;

// `GET /enlarge/params` ide pravo kroz fetch, ne kroz jsudc klijent.
beforeEach(() =>
  vi.stubGlobal("fetch", (...args: Parameters<typeof fetch>) => server.fetch(...args)),
);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const zero = { queued: 0, running: 0, done: 0, failed: 0, canceled: 0 };
const batch = (statuses: Job["status"][]): BatchState => {
  const counts = { ...zero };
  for (const status of statuses) counts[status]++;
  return {
    batch_id: "g1",
    params: { model: "general", scale: 2, denoise: 0.5, tile: 256 },
    preset: null,
    total: statuses.length,
    counts,
    progress: 40,
    created_at: "2026-12-29T18:00:00Z",
    started_at: "2026-12-29T18:00:00Z",
    finished_at: counts.queued + counts.running > 0 ? null : "2026-12-29T18:01:05Z",
    active_seconds: 65,
  };
};

async function show(statuses: Job["status"][]) {
  const jobs = statuses.map((status, i) => ({
    ...job({
      id: `j${i + 1}`,
      photo_id: `p${i + 1}`,
      status,
      progress: status === "running" ? 42 : 0,
      error: status === "failed" ? "Nema memorije." : null,
      result_file_id: status === "done" ? "r1" : null,
    }),
    batch_id: "g1",
  }));
  server = fakeServer(
    { photos, jobs },
    {
      "jobs.batch": () => ({ ...batch(statuses), concurrency: 8 }),
      "jobs.retry_failed": () => ({ retried: 1 }),
      "jobs.cancel_batch": () => ({ canceled: 2 }),
      "jobs.cancel": () => ({}),
    },
  );
  const onOpenPhoto = vi.fn();
  renderApp(<BatchScreen id="g1" onClose={() => {}} onOpenPhoto={onOpenPhoto} />, server.fetch);
  await screen.findByRole("button", { name: "a.png" });
  const called = (action: string) => server.calls.filter(([name]) => name === action);
  return { onOpenPhoto, called };
}

const row = (name: string) =>
  within(screen.getByRole("button", { name }).closest("li") as HTMLElement);
const button = (name: string | RegExp) => screen.queryByRole("button", { name });
const zip = () => screen.queryByRole("link", { name: /ZIP/ });

test("sve je uspelo: ZIP za celu grupu, bez otkazivanja i ponavljanja", async () => {
  const { onOpenPhoto } = await show(["done", "done", "done"]);
  expect(screen.getByText("Sve je uspelo")).toBeTruthy();
  expect(screen.getByText("završeno 3 / 3 · trajalo 1:05")).toBeTruthy();
  expect(zip()?.textContent).toBe("Preuzmi ZIP (3)");
  expect(zip()?.getAttribute("href")).toBe("/enlarge/results.zip?batch=g1");
  expect(button("Otkaži sve")).toBeNull();
  expect(button(/Ponovi neuspele/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "b.png" }));
  expect(onOpenPhoto.mock.calls[0]?.[0]).toBe("p2");
});

test("deo nije uspeo: razlog u redu, i ponavljanje samo neuspelih", async () => {
  const { called } = await show(["done", "failed", "canceled"]);
  expect(screen.getByText("Deo nije uspeo")).toBeTruthy();
  expect(screen.getByText("završeno 1 / 3 · neuspelo 1 · otkazano 1 · trajalo 1:05")).toBeTruthy();
  expect(row("b.png").getByRole("alert").textContent).toBe("Nema memorije.");
  expect(zip()?.textContent).toBe("Preuzmi ZIP (1)");
  fireEvent.click(button("Ponovi neuspele (1)") as HTMLElement);
  await waitFor(() => expect(called("jobs.retry_failed")).toHaveLength(1));
});

test("otkazano: nema rezultata, pa ni ZIP-a", async () => {
  await show(["canceled", "canceled", "canceled"]);
  expect(screen.getAllByText("Otkazano")).toHaveLength(4); // grupa i sva tri reda
  expect(screen.getByText("završeno 0 / 3 · otkazano 3 · trajalo 1:05")).toBeTruthy();
  expect(zip()).toBeNull();
  expect(button(/Ponovi neuspele/)).toBeNull();
});

test("u toku: koliko radi istovremeno, otkazivanje jedne i svih", async () => {
  const { called } = await show(["running", "queued", "done"]);
  expect(screen.getByText(/istovremeno radi 1 \(najviše 8\) · proteklo 1:0\d/)).toBeTruthy();
  expect(row("a.png").getByText(/^42%/)).toBeTruthy();

  fireEvent.click(row("b.png").getByRole("button", { name: "Otkaži" }));
  await waitFor(() => expect(called("jobs.cancel")).toEqual([["jobs.cancel", { id: "j2" }]]));

  fireEvent.click(button("Otkaži sve") as HTMLElement);
  const dialog = await screen.findByRole("alertdialog");
  expect(called("jobs.cancel_batch")).toEqual([]);
  fireEvent.click(within(dialog).getByRole("button", { name: "Otkaži sve" }));
  await waitFor(() => expect(called("jobs.cancel_batch")).toHaveLength(1));
});

test("ishod grupe", () => {
  expect(outcomeOf({ total: 2, counts: { ...zero, failed: 2 } })).toBe("failed");
  expect(outcomeOf({ total: 2, counts: { ...zero, failed: 1, running: 1 } })).toBe("running");
  expect(outcomeOf({ total: 2, counts: { ...zero, done: 1, canceled: 1 } })).toBe("stopped");
});

async function showRun(estimate: object) {
  server = fakeServer(
    { photos },
    {
      "jobs.estimate": () => ({ based_on: 0, ahead: 0, concurrency: 8, ...estimate }),
      "jobs.create_batch": () => ({ batch_id: "g2", ids: [] }),
    },
  );
  const onStarted = vi.fn();
  renderApp(
    <RunScreen
      photoIds={["p3", "p1"]}
      settings={{ values: { scale: 3 }, presetId: null }}
      onSettings={() => {}}
      onClose={() => {}}
      onStarted={onStarted}
    />,
    server.fetch,
  );
  await screen.findByText("Uvećanje: 2 fotografije");
  return onStarted;
}

test("pregled pre pokretanja: dimenzije, procena i isti parametri za sve", async () => {
  const onStarted = await showRun({ seconds: 130, based_on: 5, ahead: 2 });
  expect(screen.getAllByText("300 × 240")).toHaveLength(2);
  expect(await screen.findByText("oko 2 min")).toBeTruthy();
  expect(screen.getByText(/iz 5 ranijih obrada/)).toBeTruthy();
  expect(screen.getByText(/U redu su već 2 obrade/)).toBeTruthy();
  fireEvent.click(button("Pokreni 2 obrade") as HTMLElement);
  await waitFor(() => expect(onStarted).toHaveBeenCalledWith("g2"));
  const sent = server.calls.find(([action]) => action === "jobs.create_batch")?.[1];
  expect(sent).toEqual({
    photo_ids: ["p1", "p3"],
    params: { model: "general", scale: 3, denoise: 0.5, tile: 256 },
  });
});

test("bez ranijih obrada piše da procene nema", async () => {
  await showRun({ seconds: null });
  expect(
    await screen.findByText("Procene trajanja nema: modelom „Opšti, brz” još ništa nije obrađeno."),
  ).toBeTruthy();
});

test("gruba procena se zaokružuje", () => {
  expect([1, 22, 59, 130, 4000, 7200].map(roughDuration)).toEqual([
    "5 s",
    "25 s",
    "1 min",
    "2 min",
    "1 h 10 min",
    "2 h",
  ]);
});
