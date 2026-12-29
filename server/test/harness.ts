import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { addPhoto, PHOTO_FILES } from "../src/actions.ts";
import { type AppOptions, buildApp } from "../src/app.ts";

export const FILES = `/vola/files/${PHOTO_FILES.instanceType}/${PHOTO_FILES.instanceId}`;

export const FAKE_PROCESSOR: AppOptions["processor"] = [
  process.execPath,
  fileURLToPath(new URL("fake-processor.ts", import.meta.url)),
];

export const sample = (name: string) =>
  readFile(fileURLToPath(new URL(`../../samples/${name}`, import.meta.url)));

/** Prazna baza i folder za jedan fajl testova; fajlovi rade istovremeno, pa svaki ima svoje ime. */
export async function createSandbox(database: string) {
  assert.ok(process.env.DATABASE_URL, "DATABASE_URL nije postavljen: pokrenuti `make env`");
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  await admin.query(`drop database if exists ${database} with (force)`);
  await admin.query(`create database ${database}`);
  await admin.end();
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${database}`;
  const root = await mkdtemp(join(tmpdir(), "photo-enlarge-"));
  return {
    root,
    options: {
      databaseUrl: url.href,
      storagePath: join(root, "storage"),
      processor: FAKE_PROCESSOR,
      limits: { concurrency: 2, threadsPerJob: 3 },
    } satisfies AppOptions,
    remove: () => rm(root, { recursive: true, force: true }),
  };
}

/** Čeka da `check` vrati nešto; pada posle 15 s, da greška ne zaglavi ceo test. */
export async function until<T>(
  check: () => Promise<T | false | undefined>,
  what: string,
): Promise<T> {
  for (const deadline = Date.now() + 15_000; Date.now() < deadline; await sleep(20)) {
    const value = await check();
    if (value) return value;
  }
  throw new Error(`nije dočekano: ${what}`);
}

export type TestApp = Awaited<ReturnType<typeof startApp>>;

export async function startApp(options: AppOptions) {
  const app = await buildApp(options);
  const origin = await app.listen({ host: "127.0.0.1", port: 0 });

  /** Ceo odgovor akcije, i kada je greška. */
  // biome-ignore lint/suspicious/noExplicitAny: test proverava sadržaj odgovora
  async function udc(action: string, payload: unknown): Promise<any> {
    const response = await fetch(`${origin}/udc/${action}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    return response.json();
  }

  /** Sadržaj uspešnog odgovora. */
  async function call(action: string, payload: unknown) {
    const answer = await udc(action, payload);
    assert.equal(answer.kind, `udc.${action}.ok`, JSON.stringify(answer));
    return answer.payload;
  }

  async function upload(bytes: Buffer, name: string): Promise<string> {
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(bytes)]), name);
    const response = await fetch(`${origin}${FILES}`, { method: "POST", body: form });
    assert.equal(response.status, 201);
    return (await response.json()).id;
  }

  async function photo(bytes: Buffer, name: string): Promise<string> {
    return (await call(addPhoto.name, { file_id: await upload(bytes, name) })).id;
  }

  return { origin, udc, call, upload, photo, close: () => app.close() };
}
