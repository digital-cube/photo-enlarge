import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import pg from "pg";
import sharp from "sharp";
import { addPhoto } from "../src/actions.ts";
import { buildApp } from "../src/app.ts";
import { createSandbox, FILES, sample, startApp, type TestApp } from "./harness.ts";

const SAMPLES = [
  { file: "graffiti-painter-1016x1206.webp", width: 1016, height: 1206 },
  { file: "graffiti-weathered-1124x1396.webp", width: 1124, height: 1396 },
];

let sandbox: Awaited<ReturnType<typeof createSandbox>>;
let app: TestApp;
let origin: string;
let udc: TestApp["udc"];
let upload: TestApp["upload"];

before(async () => {
  sandbox = await createSandbox("photo_enlarge_test");
  app = await startApp(sandbox.options);
  ({ origin, udc, upload } = app);
});

after(async () => {
  await app?.close();
  await sandbox?.remove();
});

test("sva tri dela dele jednu bazu i imaju sve svoje tabele", async () => {
  const client = new pg.Client({ connectionString: sandbox.options.databaseUrl });
  await client.connect();
  const { rows } = await client.query(
    "select tablename from pg_tables where schemaname = 'public'",
  );
  await client.end();
  const tables = rows.map((row) => row.tablename);
  for (const name of ["photos", "presets", "jobs", "vola_file", "memento_event"]) {
    assert.ok(tables.includes(name), `nema tabele ${name}`);
  }
});

test("describe radi za sve kolekcije", async () => {
  for (const collection of ["photos", "presets", "jobs"]) {
    const answer = await udc("describe", { collection });
    assert.equal(answer.kind, "udc.describe.ok", JSON.stringify(answer));
  }
});

test("vola i memento odgovaraju da su zdravi", async () => {
  const mementoHealth = await fetch(`${origin}/memento/api/health`);
  assert.equal(mementoHealth.status, 200);
  const volaHealth = await fetch(`${origin}/vola/health/ready`);
  assert.equal((await volaHealth.json()).status, "ok");
});

test("primeri se šalju u vola, preuzimaju nazad i pojavljuju u photos", async () => {
  for (const { file, width, height } of SAMPLES) {
    const bytes = await sample(file);
    const fileId = await upload(bytes, file);

    const download = await fetch(`${origin}${FILES}/${fileId}`);
    assert.equal(download.status, 200);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), bytes);

    const added = await udc(addPhoto.name, { file_id: fileId });
    assert.equal(added.kind, "udc.photos.add.ok", JSON.stringify(added));
    const again = await udc(addPhoto.name, { file_id: fileId });
    assert.equal(again.payload.id, added.payload.id, "isti fajl ne sme da napravi dva reda");

    const { payload } = await udc("read", { collection: "photos", id: added.payload.id });
    const { name, format, size_bytes, thumb_url } = payload.row;
    assert.deepEqual(
      { name, format, size_bytes, width: payload.row.width, height: payload.row.height },
      { name: file, format: "webp", size_bytes: bytes.length, width, height },
    );

    const thumb = await fetch(`${origin}${thumb_url}`);
    assert.equal(thumb.status, 200);
    assert.equal(thumb.headers.get("x-thumbnail-status"), "ready");
  }
  const list = await udc("list", { collection: "photos" });
  assert.equal(list.payload.total, SAMPLES.length);
});

test("photos.add odbija nepostojeći fajl i fajl koji nije slika", async () => {
  const missing = await udc(addPhoto.name, { file_id: "00000000-0000-4000-8000-00000000dead" });
  assert.equal(missing.payload.code, "not_found");
  const text = await upload(Buffer.from("nije slika"), "beleska.txt");
  const refused = await udc(addPhoto.name, { file_id: text });
  assert.equal(refused.payload.code, "validation_error");
  assert.equal((await fetch(`${origin}${FILES}/${text}`)).status, 404, "odbijen fajl se briše");
});

test("photos.add odbija format koji procesor ne čita", async () => {
  const gif = await sharp({ create: { width: 4, height: 4, channels: 3, background: "teal" } })
    .gif()
    .toBuffer();
  const refused = await udc(addPhoto.name, { file_id: await upload(gif, "slika.gif") });
  assert.match(refused.payload.message, /format gif nije podržan/);
});

test("jobs i photos se menjaju samo preko svojih akcija", async () => {
  const { payload } = await udc("list", { collection: "photos" });
  const row = { photo_id: payload.rows[0].__meta.id, params: { scale: 2 } };
  const refused = await udc("mutate", { collection: "jobs", op: "insert", row });
  assert.equal(refused.kind, "udc.mutate.err");
  const { id } = payload.rows[0].__meta;
  const kept = await udc("mutate", { collection: "photos", op: "delete", id });
  assert.equal(kept.kind, "udc.mutate.err");
});

test("vola ne daje ključ zahtevima sa drugih sajtova", async () => {
  const response = await fetch(`${origin}${FILES}`, {
    headers: { "sec-fetch-site": "cross-site" },
  });
  assert.equal(response.status, 401);
});

test("servis se ponovo diže nad istom bazom", async () => {
  const second = await buildApp(sandbox.options);
  await second.close();
});
