import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { buildApp } from "../src/app.ts";
import { createSandbox, startApp, type TestApp } from "./harness.ts";

let sandbox: Awaited<ReturnType<typeof createSandbox>>;
let app: TestApp;
let page: string;

/** Isti build kao `make build`, u privremeni folder. */
before(async () => {
  sandbox = await createSandbox("photo_enlarge_test_web");
  const webRoot = join(sandbox.root, "dist");
  await promisify(execFile)("npx", ["vite", "build", "--outDir", webRoot], {
    cwd: fileURLToPath(new URL("../../web", import.meta.url)),
  });
  app = await startApp({ ...sandbox.options, webRoot });
  page = await (await fetch(app.origin)).text();
});

after(async () => {
  await app?.close();
  await sandbox?.remove();
});

const get = (path: string) => fetch(`${app.origin}${path}`);

test("izgrađeni web i API su na istom portu", async () => {
  const scripts = [...page.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]);
  assert.ok(scripts.length >= 2, `strana nema izgrađene fajlove: ${page}`);
  for (const path of scripts) {
    const response = await get(path ?? "");
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("cache-control") ?? "", /max-age=31536000, immutable/);
  }
  assert.equal((await get("/")).headers.get("cache-control"), "no-cache");

  assert.equal((await get("/enlarge/params")).status, 200);
  assert.equal((await get("/vola/health/ready")).status, 200);
  assert.equal((await get("/memento/api/health")).status, 200);
  const answer = await app.udc("describe", { collection: "photos" });
  assert.equal(answer.kind, "udc.describe.ok");
});

test("putanja aplikacije vraća stranu, a nepostojeći API i fajl 404", async () => {
  for (const path of ["/?photo=abc", "/groups", "/groups/12/"]) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    assert.equal(await response.text(), page, path);
  }
  for (const path of [
    "/udc/nema",
    "/enlarge/nema",
    "/vola/nema",
    "/memento/nema",
    "/assets/x.js",
  ]) {
    const response = await get(path);
    assert.notEqual(response.status, 200, path);
    assert.notEqual(await response.text(), page, path);
  }
});

test("putanje koje traže skeneri su 404", async () => {
  for (const path of [
    "/.env",
    "/.env?raw",
    "/.git/config",
    "/vite.config.ts?raw",
    "/@fs/proc/self/environ?raw",
    "/@id/x",
    "/src/main.tsx",
    "/%2e%2e/package.json",
    "/assets/..%2f..%2fpackage.json",
    "/index.php",
  ]) {
    const response = await get(path);
    assert.equal(response.status, 404, path);
    assert.deepEqual(Object.keys(await response.json()).includes("error"), true, path);
  }
});

test("bez izgrađenog weba produkcioni servis se ne podiže", async () => {
  const webRoot = join(sandbox.root, "prazno");
  await assert.rejects(buildApp({ ...sandbox.options, webRoot }), /make build/);
});
