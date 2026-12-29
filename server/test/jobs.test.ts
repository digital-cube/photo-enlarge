import assert from "node:assert/strict";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { UdcClient } from "@jsudc/core/client";
import sharp from "sharp";
import { resultFiles } from "../src/actions.ts";
import { createSandbox, FILES, startApp, type TestApp } from "./harness.ts";

let sandbox: Awaited<ReturnType<typeof createSandbox>>;
let app: TestApp;
let bytes: Buffer;
let photoIds: string[];

const workDir = () => join(sandbox.root, "work");
const create = (params: object, photo = photoIds[0]) =>
  app.call("jobs.create", { photo_id: photo, params }).then((job) => job.id as string);
const read = async (id: string) => (await app.call("read", { collection: "jobs", id })).row;
const batch = (batch_id: string) => app.call("jobs.batch", { batch_id });

/** Čeka da `check` vrati nešto; pada posle 15 s, da greška ne zaglavi ceo test. */
async function until<T>(check: () => Promise<T | false | undefined>, what: string): Promise<T> {
  for (const deadline = Date.now() + 15_000; Date.now() < deadline; await sleep(20)) {
    const value = await check();
    if (value) return value;
  }
  throw new Error(`nije dočekano: ${what}`);
}
const reach = (id: string, status: string) =>
  until(async () => {
    const job = await read(id);
    return job.status === status && job;
  }, `${id} → ${status}`);
/** Privremeni folder nestaje odmah posle upisa ishoda, ne u istom trenutku. */
const cleaned = () =>
  until(async () => (await readdir(workDir())).length === 0, "prazan privremeni folder");

async function events(photoId: string, locale = "sr") {
  const url = `${app.origin}/memento/entities/photo/${photoId}/events?order=asc&locale=${locale}`;
  const response = await fetch(url);
  assert.equal(response.status, 200, await response.clone().text());
  return (await response.json()).data as {
    event_type: string;
    rendered: string;
    payload: { job_id?: string };
  }[];
}
const eventsOf = async (photoId: string, jobId: string) =>
  (await events(photoId)).filter((event) => event.payload.job_id === jobId);

before(async () => {
  sandbox = await createSandbox("photo_enlarge_test_jobs");
  app = await startApp(sandbox.options);
  bytes = await sharp({ create: { width: 10, height: 5, channels: 3, background: "teal" } })
    .png()
    .toBuffer();
  photoIds = [];
  for (let i = 0; i < 6; i++) photoIds.push(await app.photo(bytes, `slika-${i}.png`));
});

after(async () => {
  await app?.close();
  await sandbox?.remove();
});

test("posao prolazi od zahteva do rezultata u vola", async () => {
  const id = await create({ scale: 2 });
  const job = await reach(id, "done");
  // Šta nije zadato dobija podrazumevanu vrednost iz šeme procesora.
  assert.deepEqual(job.params, { model: "general", scale: 2, format: "png", threads: 0 });
  assert.equal(job.progress, 100);
  assert.equal(job.phase ?? null, null);
  assert.deepEqual([job.result_width, job.result_height], [40, 20]);
  assert.equal(job.result_size_bytes, bytes.length);
  assert.ok(job.wait_seconds >= 0 && job.duration_seconds > 0);

  const { instanceType, instanceId } = resultFiles(photoIds[0] as string);
  const url = `${app.origin}/vola/files/${instanceType}/${instanceId}/${job.result_file_id}`;
  assert.deepEqual(Buffer.from(await (await fetch(url)).arrayBuffer()), bytes);
  const info = await (await fetch(`${url}/info`)).json();
  assert.equal(info.filename, "slika-0_2x_general.png");
  await cleaned();
});

test("grupa: redosled, i nikad više obrada nego što je dozvoljeno", async () => {
  const journal = join(sandbox.root, "journal");
  const { batch_id, ids } = await app.call("jobs.create_batch", {
    photo_ids: photoIds,
    params: { journal, steps: 5, stepMs: 40 },
  });
  assert.equal(ids.length, photoIds.length);
  const state = await until(async () => {
    const current = await batch(batch_id);
    assert.ok(current.counts.running <= 2);
    return current.finished_at && current;
  }, "kraj grupe");
  assert.deepEqual(state.counts, { queued: 0, running: 0, done: 6, failed: 0, canceled: 0 });
  assert.equal(state.progress, 100);

  let running = 0;
  let most = 0;
  for (const line of (await readFile(journal, "utf8")).trim().split("\n")) {
    const [what, threads] = line.split(" ");
    running += what === "start" ? 1 : -1;
    most = Math.max(most, running);
    assert.equal(threads, "3", "procesor dobija podešeni broj niti");
  }
  assert.equal(most, 2, "dve obrade istovremeno, i nikad više");

  const rows = await Promise.all((ids as string[]).map(read));
  assert.deepEqual(
    rows.map((row) => row.photo_id),
    photoIds,
  );
  const starts = rows.map((row) => Date.parse(row.started_at));
  assert.deepEqual(
    starts,
    starts.toSorted((a, b) => a - b),
    "počinju redom kojim su navedeni",
  );
});

test("poruka procesora ostaje na poslu, a ponovni pokušaj je briše", async () => {
  const id = await create({ fail: "Parametar „scale” mora biti između 1 i 8." });
  const failed = await reach(id, "failed");
  assert.equal(failed.error, "Parametar „scale” mora biti između 1 i 8.");
  assert.equal(failed.result_file_id, undefined);
  await cleaned();

  await app.call("jobs.retry", { id });
  const again = await until(async () => {
    const job = await read(id);
    return job.attempt === 2 && job.status === "failed" && job;
  }, "drugi pokušaj");
  assert.equal(again.error, failed.error);
});

test("pad procesora bez poruke daje razumljivu grešku", async () => {
  const job = await reach(await create({ crash: true }), "failed");
  assert.match(job.error, /prekinut bez rezultata \(kod 3\): nema memorije/);
  await cleaned();
});

test("otkazivanje posla koji radi gasi podproces i oslobađa mesto", async () => {
  const hanging = await Promise.all([create({ hang: true }), create({ hang: true })]);
  await Promise.all(hanging.map((id) => reach(id, "running")));
  const waiting = await create({});
  const canceledInQueue = await create({});
  await app.call("jobs.cancel", { id: canceledInQueue });
  assert.equal((await read(waiting)).status, "queued", "oba mesta su zauzeta");

  await app.call("jobs.cancel", { id: hanging[0] });
  assert.equal((await read(hanging[0])).status, "canceled");
  await reach(waiting, "done");
  const never = await read(canceledInQueue);
  assert.deepEqual([never.status, never.attempt], ["canceled", 0]);

  // Ponovljen odmah posle otkazivanja: stari pokušaj ne sme da dira novi.
  await app.call("jobs.cancel", { id: hanging[1] });
  await app.call("jobs.retry", { id: hanging[1] });
  const second = await until(async () => {
    const job = await read(hanging[1]);
    return job.attempt === 2 && job.status === "running" && job;
  }, "drugi pokušaj");
  assert.equal(second.error, undefined);
  await app.call("jobs.cancel", { id: hanging[1] });
  await cleaned();

  const refused = await app.udc("jobs.cancel", { id: waiting });
  assert.match(refused.payload.message, /već završen \(done\)/);
  assert.equal((await app.udc("jobs.retry", { id: waiting })).kind, "udc.jobs.retry.err");
  assert.equal((await app.udc("jobs.cancel", { id: "nema" })).payload.code, "not_found");
});

test("otkazivanje grupe", async () => {
  const { batch_id } = await app.call("jobs.create_batch", {
    photo_ids: photoIds.slice(0, 4),
    params: { hang: true },
  });
  await until(async () => (await batch(batch_id)).counts.running === 2, "dva u obradi");
  assert.deepEqual(await app.call("jobs.cancel_batch", { batch_id }), { canceled: 4 });
  assert.equal((await batch(batch_id)).counts.canceled, 4);
  assert.deepEqual(await app.call("jobs.cancel_batch", { batch_id }), { canceled: 0 });
  await cleaned();
  const unknown = await app.udc("jobs.cancel_batch", { batch_id: "nema" });
  assert.equal(unknown.payload.code, "not_found");
});

test("brisanje fotografije prekida njenu obradu", async () => {
  const photo = await app.photo(bytes, "za-brisanje.png");
  const id = await create({ hang: true, stepMs: 300 }, photo);
  await reach(id, "running");
  await app.call("photos.remove", { id: photo });
  await cleaned();
});

/** Fajlovi rezultata jedne fotografije, kako ih vidi vola. */
async function results(photoId: string): Promise<{ id: string }[]> {
  const response = await fetch(`${app.origin}/vola/files/results/${photoId}`);
  return (await response.json()).files;
}

test("brisanje pojedine obrade briše i njen rezultat", async () => {
  const photo = await app.photo(bytes, "dve-obrade.png");
  const first = await create({}, photo);
  const second = await create({}, photo);
  await reach(first, "done");
  const kept = await reach(second, "done");
  assert.equal((await results(photo)).length, 2);

  await app.call("jobs.remove", { id: first });
  assert.equal(
    (await app.udc("read", { collection: "jobs", id: first })).payload.code,
    "not_found",
  );
  assert.deepEqual(
    (await results(photo)).map((file) => file.id),
    [kept.result_file_id],
  );
  assert.equal((await app.udc("jobs.remove", { id: first })).payload.code, "not_found");
});

test("obrada u toku se ne briše dok se ne otkaže", async () => {
  const id = await create({ hang: true });
  await reach(id, "running");
  const refused = await app.udc("jobs.remove", { id });
  assert.match(refused.payload.message, /prvo treba otkazati/);
  await app.call("jobs.cancel", { id });
  await app.call("jobs.remove", { id });
  await cleaned();
});

test("brisanje fotografije briše njen fajl, obrade i rezultate", async () => {
  const photo = await app.photo(bytes, "sve-odlazi.png");
  const job = await create({}, photo);
  await reach(job, "done");
  const { file_id } = (await app.call("read", { collection: "photos", id: photo })).row;

  await app.call("photos.remove", { id: photo });
  for (const [collection, id] of [
    ["photos", photo],
    ["jobs", job],
  ]) {
    assert.equal((await app.udc("read", { collection, id })).payload.code, "not_found");
  }
  assert.deepEqual(await results(photo), []);
  assert.equal((await fetch(`${app.origin}${FILES}/${file_id}`)).status, 404);
  assert.equal((await app.udc("photos.remove", { id: photo })).payload.code, "not_found");
});

test("posle ponovnog pokretanja prekinuti poslovi idu prvi", async () => {
  // 3 koraka po 400 ms: dovoljno dugo da ih gašenje zatekne u obradi.
  const params = { steps: 3, stepMs: 400 };
  const { ids } = await app.call("jobs.create_batch", { photo_ids: photoIds.slice(0, 3), params });
  await Promise.all([reach(ids[0], "running"), reach(ids[1], "running")]);
  await app.close();
  // Kao posle naglog pada: privremeni fajlovi su ostali.
  await mkdir(join(workDir(), "job-ostatak"), { recursive: true });

  app = await startApp(sandbox.options);
  const jobs = await Promise.all((ids as string[]).map((id) => reach(id, "done")));
  assert.deepEqual(
    jobs.map((job) => job.attempt),
    [2, 2, 1],
  );
  assert.ok(Date.parse(jobs[2].started_at) >= Date.parse(jobs[0].started_at));
  await cleaned();
});

test("pregledač dobija promene i napredak bez osvežavanja", async () => {
  const stop = new AbortController();
  const seen: string[] = [];
  let ready = () => {};
  const opened = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const stream = new UdcClient({ httpUrl: app.origin }).changes({
    collections: ["jobs"],
    onOpen: () => ready(),
    onChange: async ({ ids }) => {
      for (const id of ids ?? []) {
        const { status, progress } = await read(id);
        seen.push(`${status} ${progress}`);
      }
    },
    signal: stop.signal,
  });
  await opened;
  const id = await create({ steps: 4, stepMs: 600 });
  await until(async () => seen.includes("done 100"), "kraj preko toka");
  stop.abort();
  await stream;
  assert.equal((await read(id)).status, "done");
  const progress = seen.filter((state) => /^running [1-9]/.test(state));
  assert.ok(new Set(progress).size >= 3, `napredak: ${seen.join(", ")}`);
});

test("događaji su u memento, na oba jezika, bez procenata", async () => {
  const photo = await app.photo(bytes, "dnevnik.png");
  const done = await create({ scale: 2 }, photo);
  await reach(done, "done");
  const failed = await create({ fail: "Loš parametar." }, photo);
  await reach(failed, "failed");
  const canceled = await create({ hang: true }, photo);
  await reach(canceled, "running");
  await app.call("jobs.cancel", { id: canceled });

  const types = async (id: string) =>
    (await eventsOf(photo, id)).map((event) => event.event_type.replace("ENLARGE_", ""));
  await until(async () => (await types(canceled)).includes("CANCELED"), "poslednji događaj");
  assert.deepEqual(await types(done), ["QUEUED", "STARTED", "FINISHED"]);
  assert.deepEqual(await types(failed), ["QUEUED", "STARTED", "FAILED"]);

  const serbian = await events(photo);
  assert.equal(serbian[0]?.event_type, "PHOTO_UPLOADED");
  assert.equal(serbian[0]?.rendered, "Dodata je fotografija „dnevnik.png“ (10×5).");
  assert.equal(
    serbian[1]?.rendered,
    "Uvećanje fotografije „dnevnik.png“ (general, 2×) je stavljeno u red.",
  );
  const english = (await events(photo, "en")).find((event) => event.event_type.endsWith("FAILED"));
  assert.equal(
    english?.rendered,
    "Enlargement of “dnevnik.png” (general, 4×) failed: Loš parametar.",
  );
});

test("parametri iz sačuvanog podešavanja", async () => {
  await app.call("mutate", {
    collection: "presets",
    op: "insert",
    row: { name: "za štampu", params: { scale: 3 } },
  });
  const photo_id = photoIds[0];
  const { id } = await app.call("jobs.create", { photo_id, preset: "za štampu" });
  const job = await reach(id, "done");
  assert.deepEqual([job.preset, job.params.scale], ["za štampu", 3]);

  const code = async (action: string, payload: object) =>
    (await app.udc(action, payload)).payload.code;
  assert.equal(await code("jobs.create", { photo_id, preset: "nema" }), "not_found");
  assert.equal(await code("jobs.create", { photo_id: "nema" }), "not_found");
  assert.equal(
    await code("jobs.create", { photo_id, preset: "za štampu", params: {} }),
    "validation_error",
  );
  const twice = { photo_ids: [photo_id, photo_id] };
  assert.equal(await code("jobs.create_batch", twice), "validation_error");
});

test("šema parametara se prosleđuje iz procesora", async () => {
  const response = await fetch(`${app.origin}/enlarge/params`);
  const schema = await response.json();
  assert.equal(schema.schemaVersion, 1);
  assert.ok(schema.params.some((param: { name: string }) => param.name === "scale"));
});

test("memento ključ iz servisa samo čita", async () => {
  const response = await fetch(`${app.origin}/memento/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ event_type: "X", instance_type: "photo", instance_id: "1" }),
  });
  assert.equal(response.status, 403);
});
