import assert from "node:assert/strict";
import { readdir, readlink } from "node:fs/promises";
import { get, type IncomingMessage } from "node:http";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { unzipSync } from "fflate";
import pg from "pg";
import sharp from "sharp";
import { type BatchState, batchArchiveUrl } from "../src/actions.ts";
import { makespan } from "../src/jobs/batches.ts";
import { uniqueNames } from "../src/jobs/names.ts";
import { createSandbox, startApp, type TestApp, until } from "./harness.ts";

let sandbox: Awaited<ReturnType<typeof createSandbox>>;
let app: TestApp;

const image = (background: string) =>
  sharp({ create: { width: 10, height: 5, channels: 3, background } })
    .png()
    .toBuffer();
const start = async (photo_ids: string[], params: object): Promise<string> =>
  (await app.call("jobs.create_batch", { photo_ids, params })).batch_id;
const state = (batch_id: string): Promise<BatchState & { concurrency: number }> =>
  app.call("jobs.batch", { batch_id });
const finish = (id: string) =>
  until(async () => {
    const batch = await state(id);
    return batch.finished_at !== null && batch;
  }, `kraj grupe ${id}`);

async function download(url: string) {
  const response = await fetch(`${app.origin}${url}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/zip");
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.equal(response.headers.get("content-length"), String(bytes.length));
  return unzipSync(bytes);
}

before(async () => {
  sandbox = await createSandbox("photo_enlarge_test_batches");
  app = await startApp(sandbox.options);
});

after(async () => {
  await app?.close();
  await sandbox?.remove();
});

test("procena: bez istorije je nema, a posle prve obrade postoji", async () => {
  const photo = await app.photo(await image("teal"), "procena.png");
  const estimate = (model: string) => app.call("jobs.estimate", { photo_ids: [photo], model });
  const none = { seconds: null, based_on: 0, ahead: 0, concurrency: 2 };
  assert.deepEqual(await estimate("general"), none);

  const batch = await finish(await start([photo], {}));
  const known = await estimate("general");
  assert.equal(known.based_on, 1);
  // Ista fotografija i isti model: procena je baš trajanje te obrade.
  assert.ok(Math.abs(known.seconds - batch.active_seconds) < 0.01, `${known.seconds}`);
  assert.deepEqual(await estimate("drugi"), none, "drugi model nema svoju istoriju");
});

test("procena raspoređuje poslove na slobodna mesta", () => {
  assert.equal(makespan([10, 10, 10, 10], 2), 20);
  assert.equal(makespan([10, 10, 10], 8), 10);
  assert.equal(makespan([10, 1, 1, 1], 2), 10);
});

test("ponavljanje vraća samo neuspele", async () => {
  const ids = await Promise.all(
    ["a", "b", "c", "d"].map(async (name) => app.photo(await image("navy"), `${name}.png`)),
  );
  const id = await start(ids, { failOnce: join(sandbox.root, "neuspeh"), stepMs: 60 });
  const { rows } = await app.call("list", {
    collection: "jobs",
    filter: { field: "batch_id", op: "eq", value: id },
  });
  const last = rows.find((row: { photo_id: string }) => row.photo_id === ids[3]);
  await app.call("jobs.cancel", { id: last.__meta.id });

  const before = await finish(id);
  const counts = { queued: 0, running: 0, done: 2, failed: 1, canceled: 1 };
  assert.deepEqual(before.counts, counts);

  assert.deepEqual(await app.call("jobs.retry_failed", { batch_id: id }), { retried: 1 });
  const after = await finish(id);
  assert.deepEqual(after.counts, { ...counts, done: 3, failed: 0 });
  assert.deepEqual(await app.call("jobs.retry_failed", { batch_id: id }), { retried: 0 });
  const unknown = await app.udc("jobs.retry_failed", { batch_id: "nema" });
  assert.equal(unknown.payload.code, "not_found");
});

test("lista grupa: najnovija prva, bez pojedinačnih obrada", async () => {
  const photo = await app.photo(await image("olive"), "lista.png");
  await app.call("jobs.create", { photo_id: photo, params: {} });
  const id = await start([photo], { scale: 3 });
  const finished = await finish(id);
  const { batches, total } = await app.call("jobs.batches", { limit: 2 });
  assert.equal(batches.length, 2);
  assert.ok(total > 2);
  const { concurrency, ...same } = finished;
  assert.equal(concurrency, 2);
  assert.deepEqual(batches[0], same);
  assert.equal(batches[0].params.scale, 3);
});

test("posao koji kreće baš tokom čitanja ne obara stanje grupe", async () => {
  const id = await start([await app.photo(await image("coral"), "trka.png")], { hang: true });
  await until(async () => (await state(id)).counts.running === 1, "obrada");
  const client = new pg.Client({ connectionString: sandbox.options.databaseUrl });
  await client.connect();
  await client.query(
    "update jobs set started_at = now() + interval '1 minute' where batch_id = $1 and status = 'running'",
    [id],
  );
  await client.end();
  assert.equal((await state(id)).active_seconds, 0);
  await app.call("jobs.cancel_batch", { batch_id: id });
});

test("ZIP grupe: sadržaj i nazivi, bez sudara", async () => {
  const colors = ["red", "green", "blue", "black"];
  const images = await Promise.all(colors.map(image));
  // Isti naziv, pa isti naziv sa drugim nastavkom, pa razlika samo u velikom slovu.
  const names = ["plaža.png", "plaža.png", "plaža.webp", "Plaža.png"];
  const ids: string[] = [];
  for (const [i, bytes] of images.entries()) ids.push(await app.photo(bytes, names[i] as string));
  const id = await start(ids, { scale: 2 });
  await finish(id);

  const files = await download(batchArchiveUrl(id));
  const inside = Object.keys(files);
  // vola istom nazivu u istom folderu sama dodaje „ (1)”; ostale sudare rešava ZIP.
  for (const name of inside) assert.match(name, /^plaža( \(1\))?_2x_general( \(\d\))?\.png$/i);
  assert.equal(new Set(inside.map((name) => name.toLowerCase())).size, 4, inside.join(", "));
  // Lažni procesor vraća original, pa svaka slika mora da bude u ZIP-u tačno jednom.
  const found = Object.values(files).map((bytes) => Buffer.from(bytes).toString("base64"));
  assert.deepEqual(found.sort(), images.map((bytes) => bytes.toString("base64")).sort());
});

test("ZIP izabranih: poslednji rezultat svake, uz broj onih bez rezultata", async () => {
  const photo = await app.photo(await image("pink"), "izabrana.png");
  const empty = await app.photo(await image("gray"), "bez-rezultata.png");
  await finish(await start([photo], { scale: 2 }));
  await finish(await start([photo], { scale: 3 }));
  const { url, ...rest } = await app.call("photos.archive", { photo_ids: [photo, empty] });
  assert.deepEqual(rest, { files: 1, missing: 1 });
  assert.deepEqual(Object.keys(await download(url)), ["izabrana_3x_general.png"]);

  assert.deepEqual(await app.call("photos.archive", { photo_ids: [empty] }), {
    url: null,
    files: 0,
    missing: 1,
  });
  for (const query of ["batch=nema", "selection=nema", ""]) {
    const response = await fetch(`${app.origin}/enlarge/results.zip?${query}`);
    assert.equal(response.status, 404);
  }
});

test("nazivi u ZIP-u ne prave foldere i ne preklapaju postojeće nastavke", () => {
  assert.deepEqual(uniqueNames(["../a/b.png", 'c:"d".png']), [".._a_b.png", "c__d_.png"]);
  assert.deepEqual(uniqueNames(["a.png", "a (2).png", "a.png"]), [
    "a.png",
    "a (2).png",
    "a (3).png",
  ]);
});

/** Fajlovi iz skladišta koje ovaj proces trenutno drži otvorene. */
async function openFiles(): Promise<number> {
  const paths = await Promise.all(
    (await readdir("/proc/self/fd")).map((fd) => readlink(`/proc/self/fd/${fd}`).catch(() => "")),
  );
  return paths.filter((path) => path.startsWith(join(sandbox.root, "storage"))).length;
}

test("ZIP je tok: čita koliko klijent prima, a prekid zatvara fajl", {
  skip: process.platform !== "linux",
}, async () => {
  const side = 3000; // šum se ne sažima, pa je PNG oko 27 MB
  const noise = await sharp({
    create: {
      width: side,
      height: side,
      channels: 3,
      background: "gray",
      noise: { type: "gaussian", mean: 128, sigma: 60 },
    },
  })
    .png({ compressionLevel: 0 })
    .toBuffer();
  const id = await start([await app.photo(noise, "velika.png")], {});
  await finish(id);
  await until(async () => (await openFiles()) === 0, "mirno skladište");

  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    get(`${app.origin}${batchArchiveUrl(id)}`, resolve).on("error", reject);
  });
  await until(async () => (await openFiles()) === 1, "otvoren rezultat");
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(await openFiles(), 1, "klijent ne čita, pa ni servis ne sme da pročita do kraja");
  response.destroy();
  await until(async () => (await openFiles()) === 0, "zatvoren rezultat");
});
