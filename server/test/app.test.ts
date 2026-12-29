import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import pg from "pg";
import { addPhoto, PHOTO_FILES } from "../src/actions.ts";
import { buildApp } from "../src/app.ts";

const SAMPLES = [
  { file: "graffiti-painter-1016x1206.webp", width: 1016, height: 1206 },
  { file: "graffiti-weathered-1124x1396.webp", width: 1124, height: 1396 },
];
const FILES = `/vola/files/${PHOTO_FILES.instanceType}/${PHOTO_FILES.instanceId}`;
const TEST_DB = "photo_enlarge_test";

let app: FastifyInstance;
let origin: string;
let storagePath: string;
let databaseUrl: string;

const sample = (name: string) =>
  readFile(fileURLToPath(new URL(`../../samples/${name}`, import.meta.url)));

async function udc(action: string, payload: unknown) {
  const response = await fetch(`${origin}/udc/${action}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  return response.json();
}

async function upload(bytes: Buffer, name: string): Promise<string> {
  const form = new FormData();
  form.set("file", new Blob([new Uint8Array(bytes)]), name);
  const response = await fetch(`${origin}${FILES}`, { method: "POST", body: form });
  assert.equal(response.status, 201);
  return (await response.json()).id;
}

before(async () => {
  assert.ok(process.env.DATABASE_URL, "DATABASE_URL nije postavljen: pokrenuti `make env`");
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  await admin.query(`drop database if exists ${TEST_DB} with (force)`);
  await admin.query(`create database ${TEST_DB}`);
  await admin.end();

  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${TEST_DB}`;
  databaseUrl = url.href;
  storagePath = join(await mkdtemp(join(tmpdir(), "photo-enlarge-")), "storage");
  app = await buildApp({ databaseUrl, storagePath });
  origin = await app.listen({ host: "127.0.0.1", port: 0 });
});

after(async () => {
  await app?.close();
  if (storagePath) await rm(join(storagePath, ".."), { recursive: true, force: true });
});

test("sva tri dela dele jednu bazu i imaju sve svoje tabele", async () => {
  const client = new pg.Client({ connectionString: databaseUrl });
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
});

test("jobs prima posao za fotografiju i odbija nepoznat status", async () => {
  const { payload } = await udc("list", { collection: "photos" });
  const row = { photo_id: payload.rows[0].__meta.id, params: { scale: 2 } };
  const created = await udc("mutate", { collection: "jobs", op: "insert", row });
  assert.equal(created.kind, "udc.mutate.ok", JSON.stringify(created));
  assert.equal(created.payload.row.status, "queued");
  const refused = await udc("mutate", {
    collection: "jobs",
    op: "insert",
    row: { ...row, status: "nepoznat" },
  });
  assert.equal(refused.kind, "udc.mutate.err");
});

test("vola ne daje ključ zahtevima sa drugih sajtova", async () => {
  const response = await fetch(`${origin}${FILES}`, {
    headers: { "sec-fetch-site": "cross-site" },
  });
  assert.equal(response.status, 401);
});

test("servis se ponovo diže nad istom bazom", async () => {
  const second = await buildApp({ databaseUrl, storagePath });
  await second.close();
});
