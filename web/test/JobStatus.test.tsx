import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { JobStatus } from "../src/jobs/JobStatus.tsx";
import { formatDuration, type Job } from "../src/jobs/jobs.ts";
import { job, renderApp } from "./harness.tsx";

afterEach(cleanup);

function show(shown: Partial<Job>) {
  const onCancel = vi.fn();
  const onRetry = vi.fn();
  renderApp(<JobStatus job={job(shown)} busy={false} onCancel={onCancel} onRetry={onRetry} />);
  return { onCancel, onRetry };
}
const button = (name: string) => screen.queryByRole("button", { name });

test("u redu: napredak je neodređen, a posao može da se otkaže", () => {
  const { onCancel } = show({ status: "queued" });
  expect(screen.getByText("Čeka u redu")).toBeTruthy();
  expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBeNull();
  fireEvent.click(button("Otkaži") as HTMLElement);
  expect(onCancel).toHaveBeenCalledOnce();
});

test("u toku: procenat, faza i proteklo vreme", () => {
  const started_at = new Date(Date.now() - 65_500).toISOString();
  show({ status: "running", progress: 42, phase: "upscale", started_at });
  expect(screen.getByText("42% · uvećavanje · proteklo 1:05")).toBeTruthy();
  expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("42");
  expect(button("Pokušaj ponovo")).toBeNull();
});

test("nepoznata faza se prikazuje kako je stigla", () => {
  show({ status: "running", progress: 5, phase: "denoise2" });
  expect(screen.getByText("5% · denoise2")).toBeTruthy();
});

test("neuspeh: poruka procesora i ponovni pokušaj", () => {
  const { onRetry } = show({ status: "failed", error: "Parametar „overlap” je prevelik." });
  expect(screen.getByRole("alert").textContent).toBe("Parametar „overlap” je prevelik.");
  expect(screen.queryByRole("progressbar")).toBeNull();
  fireEvent.click(button("Pokušaj ponovo") as HTMLElement);
  expect(onRetry).toHaveBeenCalledOnce();
});

test("završeno: bez napretka i bez dugmadi", () => {
  show({ status: "done", progress: 100 });
  expect(screen.getByText("Završeno")).toBeTruthy();
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.queryAllByRole("button")).toEqual([]);
});

test("trajanje", () => {
  expect(formatDuration(8.42, "sr-Latn-RS")).toBe("8,4 s");
  expect(formatDuration(59.96, "sr-Latn-RS")).toBe("1:00");
  expect(formatDuration(3727, "sr-Latn-RS")).toBe("1:02:07");
});
