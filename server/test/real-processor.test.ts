import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { resultFiles } from "../src/actions.ts";
import { createSandbox, sample, startApp, type TestApp } from "./harness.ts";

let sandbox: Awaited<ReturnType<typeof createSandbox>>;
let app: TestApp;

before(async () => {
  sandbox = await createSandbox("photo_enlarge_test_real");
  const enlarge = fileURLToPath(new URL("../../processor/.venv/bin/enlarge", import.meta.url));
  app = await startApp({ ...sandbox.options, processor: [enlarge] });
});

after(async () => {
  await app?.close();
  await sandbox?.remove();
});

async function finished(id: string) {
  for (;;) {
    const { row } = await app.call("read", { collection: "jobs", id });
    if (row.finished_at) return row;
    await sleep(100);
  }
}

test("pravi procesor: od zahteva do rezultata u vola", { timeout: 120_000 }, async () => {
  const small = await sharp(await sample("graffiti-painter-1016x1206.webp"))
    .resize(96, 64, { fit: "cover" })
    .webp()
    .toBuffer();
  const photo_id = await app.photo(small, "isečak.webp");
  const params = { model: "general", scale: 2, format: "webp" };
  const { id } = await app.call("jobs.create", { photo_id, params });
  const job = await finished(id);
  assert.equal(job.error, undefined);
  assert.equal(job.status, "done");
  assert.equal(job.params.tile, 256, "podrazumevane vrednosti su iz prave šeme");

  const { instanceType, instanceId } = resultFiles(photo_id);
  const response = await fetch(
    `${app.origin}/vola/files/${instanceType}/${instanceId}/${job.result_file_id}`,
  );
  const result = Buffer.from(await response.arrayBuffer());
  const { width, height, format } = await sharp(result).metadata();
  assert.deepEqual({ width, height, format }, { width: 192, height: 128, format: "webp" });
  assert.equal(job.result_size_bytes, result.length);
});

test("pravi procesor: loš parametar daje njegovu poruku", { timeout: 120_000 }, async () => {
  const photo_id = await app.photo(await sample("graffiti-painter-1016x1206.webp"), "a.webp");
  const { id } = await app.call("jobs.create", { photo_id, params: { scale: 99 } });
  const job = await finished(id);
  assert.equal(job.status, "failed");
  assert.equal(job.error, "Parametar „scale” mora biti između 1 i 8.");
});
