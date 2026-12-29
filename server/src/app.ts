import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import fastifyWebsocket from "@fastify/websocket";
import * as memento from "@jsmemento/server";
import { UdcError } from "@jsudc/core";
import { createChangeFeed, createDispatcher, loadRegistry, udcPlugin } from "@jsudc/server";
import { connect, makeSource } from "@jsudc/server/postgres";
import * as vola from "@vol-a/server";
import { eq } from "drizzle-orm";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import sharp from "sharp";
import { addPhoto, PHOTO_FILES } from "./actions.ts";
import { runAllMigrations } from "./db/migrate.ts";
import { photos } from "./db/schema.ts";
import { issueServerKey } from "./vola-key.ts";

const COLLECTIONS = fileURLToPath(new URL("../../collections", import.meta.url));

export interface AppOptions {
  databaseUrl: string;
  /** Folder u kome vola čuva fajlove. */
  storagePath: string;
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

  // Alat je interni i nema prijavu: pregledač ne zna za vola ključ, servis ga dodaje umesto
  // njega. Zahtevi sa drugih sajtova ga ne dobijaju.
  const volaKey = await issueServerKey(volaDb.db);
  app.addHook("onRequest", async (request) => {
    if (
      request.url.startsWith("/vola/") &&
      !request.headers.authorization &&
      request.headers["sec-fetch-site"] !== "cross-site"
    ) {
      request.headers["x-api-key"] ??= volaKey;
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
    }),
  });

  const bus = new memento.LocalBus();
  await app.register(memento.mementoPlugin, {
    prefix: "/memento",
    db: mementoDb.db,
    publisher: bus,
    stream: { feed: bus },
    defaultLocale: "sr",
  });

  const registry = loadRegistry(COLLECTIONS, (asset, reg) =>
    makeSource(asset, { db, registry: reg }),
  );
  const changes = createChangeFeed();
  const dispatcher = createDispatcher(registry, { log: app.log, changes });

  dispatcher.register(addPhoto, async ({ file_id }) => {
    const base = `/vola/files/${PHOTO_FILES.instanceType}/${PHOTO_FILES.instanceId}/${file_id}`;
    const [info, file] = await Promise.all([app.inject(`${base}/info`), app.inject(base)]);
    if (info.statusCode === 404) throw new UdcError("not_found", `vola fajl ${file_id} ne postoji`);
    if (info.statusCode !== 200 || file.statusCode !== 200) {
      throw new Error(`vola: ${info.statusCode} / ${file.statusCode} za ${file_id}`);
    }
    const image = await sharp(file.rawPayload)
      .metadata()
      .catch(() => {
        throw new UdcError("validation_error", "fajl nije slika koju umemo da pročitamo");
      });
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
      .returning({ id: photos.id });
    if (created) {
      changes.notify("photos", { op: "insert", ids: [created.id] });
      return created;
    }
    const [existing] = await db
      .select({ id: photos.id })
      .from(photos)
      .where(eq(photos.file_id, file_id));
    if (!existing) throw new Error(`fotografija za ${file_id} je obrisana tokom upisa`);
    return existing;
  });

  await app.register(udcPlugin, { dispatcher, registry, swagger: false });
  return app;
}
