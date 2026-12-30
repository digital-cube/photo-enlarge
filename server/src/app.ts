import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import fastifyWebsocket from "@fastify/websocket";
import * as memento from "@jsmemento/server";
import { UdcError } from "@jsudc/core";
import { createChangeFeed, createDispatcher, loadRegistry, udcPlugin } from "@jsudc/server";
import { connect, makeSource, PostgresTableSource } from "@jsudc/server/postgres";
import * as vola from "@vol-a/server";
import { eq } from "drizzle-orm";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import sharp from "sharp";
import { addPhoto, PARAMS_ROUTE, PHOTO_FILES, PHOTO_FORMATS } from "./actions.ts";
import { Activity } from "./activity.ts";
import { runAllMigrations } from "./db/migrate.ts";
import { photos } from "./db/schema.ts";
import { Files } from "./files.ts";
import { registerJobActions } from "./jobs/actions.ts";
import { registerArchive } from "./jobs/archive.ts";
import type { Limits } from "./jobs/limits.ts";
import { type Command, describeProcessor, type ProcessorSchema } from "./jobs/processor.ts";
import { JobQueue } from "./jobs/queue.ts";
import { issueServerKey } from "./vola-key.ts";
import { serveWeb } from "./web.ts";

/** Rezultat 8× ume da pređe podrazumevanih 512 MB iz vola. */
const MAX_FILE_BYTES = 4 * 1024 ** 3;
const COLLECTIONS = fileURLToPath(new URL("../../collections", import.meta.url));

export interface AppOptions {
  databaseUrl: string;
  /** Folder u kome vola čuva fajlove. */
  storagePath: string;
  /** Kako se pokreće program `enlarge`. */
  processor: Command;
  limits: Limits;
  /** Folder izgrađenog weba; kad nije zadat, servis služi samo API. */
  webRoot?: string;
  logger?: FastifyServerOptions["logger"];
}

/** Jedan proces: jsudc na /udc, vola na /vola, memento na /memento, sve nad istom bazom. */
export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const { databaseUrl } = options;
  const storagePath = resolve(options.storagePath);

  const { db, pool, close } = connect(databaseUrl);
  await runAllMigrations(pool);
  const volaDb = vola.connect(databaseUrl);
  const mementoDb = memento.connect(databaseUrl);

  const app = Fastify({ logger: options.logger ?? false });
  app.addHook("onClose", async () => {
    await queue.close(); // obrade upisuju u bazu, pa se gase pre nje
    await Promise.all([close(), volaDb.close(), mementoDb.close()]);
  });

  // Jedan WebSocket server za ceo proces; vola i memento koriste ovaj umesto da prave svoje.
  await app.register(fastifyWebsocket, {
    options: {
      maxPayload: 64 * 1024,
      handleProtocols: (offered: Set<string>) =>
        offered.has("vola.v1")
          ? vola.selectSubprotocol(offered)
          : memento.selectSubprotocol(offered),
    },
  });

  const bus = new memento.LocalBus();
  const activity = await Activity.open(mementoDb.db, bus, app.log);

  // Alat je interni i nema prijavu: pregledač ne zna za vola i memento ključ, servis ih dodaje
  // umesto njega. Zahtevi sa drugih sajtova ih ne dobijaju. Memento ključ samo čita.
  const keys = {
    "/vola/": await issueServerKey(volaDb.db),
    "/memento/": await activity.issueReadKey(),
  };
  app.addHook("onRequest", async (request) => {
    if (request.headers.authorization || request.headers["sec-fetch-site"] === "cross-site") return;
    for (const [prefix, key] of Object.entries(keys)) {
      if (request.url.startsWith(prefix)) request.headers["x-api-key"] ??= key;
    }
  });
  await app.register(vola.volaPlugin, {
    prefix: "/vola",
    lookups: vola.emptyLookups(),
    menu: false,
    db: volaDb.db,
    config: vola.loadConfig({
      VOLA_DATABASE_URL: databaseUrl,
      VOLA_STORAGE_PATH: storagePath,
      VOLA_KEY_FILE: resolve(storagePath, "../vola.key"),
      VOLA_PEPPER_FILE: resolve(storagePath, "../vola.pepper"),
      VOLA_RECORD_CANDIDATES: "false",
      VOLA_MAX_UPLOAD_BYTES: String(MAX_FILE_BYTES),
    }),
  });

  await app.register(memento.mementoPlugin, {
    prefix: "/memento",
    db: mementoDb.db,
    publisher: bus,
    stream: { feed: bus },
    renderer: activity.renderer,
    defaultLocale: "sr",
  });

  // Ove kolekcije menjaju samo akcije photos.* i jobs.*: one vode računa i o fajlovima i o redu.
  const readOnly = { db, idType: "text", versionColumn: "row_version", readOnly: true } as const;
  const registry = loadRegistry(COLLECTIONS, (asset, reg) => {
    const { name, schema } = asset;
    if (name === "photos") return new PostgresTableSource({ ...readOnly, schema, table: name });
    if (name !== "jobs") return makeSource(asset, { db, registry: reg });
    return new PostgresTableSource({
      ...readOnly,
      schema,
      table: name,
      fields: {
        wait_seconds: { sql: "extract(epoch from started_at - queued_at)::float8" },
        duration_seconds: { sql: "extract(epoch from finished_at - started_at)::float8" },
        result_size_bytes: { sql: "result_size_bytes::float8" },
      },
    });
  });
  const changes = createChangeFeed();
  const dispatcher = createDispatcher(registry, { log: app.log, changes });

  const files = new Files(app);
  const queue = new JobQueue({
    db,
    files,
    activity,
    changes,
    log: app.log,
    command: options.processor,
    limits: options.limits,
    workDir: resolve(storagePath, "../work"),
  });
  let schema: Promise<ProcessorSchema> | undefined;
  const processorSchema = () => {
    schema ??= describeProcessor(options.processor).catch((error) => {
      schema = undefined; // greška se ne pamti: sledeći zahtev pokušava ponovo
      throw error;
    });
    return schema;
  };
  const { concurrency } = options.limits;
  registerJobActions(dispatcher, { db, queue, concurrency, schema: processorSchema });
  registerArchive(app, dispatcher, { db, files });
  app.get(PARAMS_ROUTE, processorSchema);

  dispatcher.register(addPhoto, async ({ file_id }) => {
    const base = `/vola/files/${PHOTO_FILES.instanceType}/${PHOTO_FILES.instanceId}/${file_id}`;
    const [info, file] = await Promise.all([app.inject(`${base}/info`), app.inject(base)]);
    if (info.statusCode === 404) throw new UdcError("not_found", `vola fajl ${file_id} ne postoji`);
    if (info.statusCode !== 200 || file.statusCode !== 200) {
      throw new Error(`vola: ${info.statusCode} / ${file.statusCode} za ${file_id}`);
    }
    // Odbijen fajl niko više ne bi našao, pa se odmah briše.
    const refuse = async (reason: string) => {
      await files.remove(PHOTO_FILES, file_id);
      return new UdcError("validation_error", reason);
    };
    const image = await sharp(file.rawPayload)
      .metadata()
      .catch(() => null);
    if (!image) throw await refuse("fajl nije slika koju umemo da pročitamo");
    if (!PHOTO_FORMATS.some((format) => format === image.format)) {
      throw await refuse(`format ${image.format} nije podržan`);
    }
    const [created] = await db
      .insert(photos)
      .values({
        name: info.json().filename,
        file_id,
        // Dimenzije kako se slika prikazuje, posle EXIF rotacije.
        width: image.autoOrient.width,
        height: image.autoOrient.height,
        format: image.format,
        size_bytes: file.rawPayload.length,
      })
      .onConflictDoNothing({ target: photos.file_id })
      .returning();
    if (created) {
      changes.notify("photos", { op: "insert", ids: [created.id] });
      const { name, width, height, format } = created;
      await activity.record("PHOTO_UPLOADED", created.id, { name, width, height, format, file_id });
      return { id: created.id };
    }
    const [existing] = await db
      .select({ id: photos.id })
      .from(photos)
      .where(eq(photos.file_id, file_id));
    if (!existing) throw new Error(`fotografija za ${file_id} je obrisana tokom upisa`);
    return existing;
  });

  await app.register(udcPlugin, { dispatcher, registry, swagger: false });
  if (options.webRoot) await serveWeb(app, options.webRoot);

  await queue.recover();
  // Prvi poslovi zovu vola rute, koje rade tek kad je servis spreman.
  app.addHook("onReady", async () => queue.wake());
  return app;
}
