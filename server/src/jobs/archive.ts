import { randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import type { Dispatcher } from "@jsudc/server";
import type { Db } from "@jsudc/server/postgres";
import { and, asc, desc, eq, inArray, isNotNull, type SQL } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import yazl from "yazl";
import { ARCHIVE_ROUTE, archivePhotos, resultFiles } from "../actions.ts";
import { jobs, photos } from "../db/schema.ts";
import type { Files } from "../files.ts";
import { resultName, uniqueNames } from "./names.ts";

/** Koliko dugo važi adresa ZIP-a sa izabranim fotografijama. */
const SELECTION_TTL_MS = 10 * 60_000;

interface ArchiveDeps {
  db: Db;
  files: Files;
}

/** Rezultati više obrada u jednom ZIP-u, koji nastaje dok se šalje. */
export function registerArchive(
  app: FastifyInstance,
  dispatcher: Dispatcher,
  { db, files }: ArchiveDeps,
) {
  /** Oznaka iz adrese → ID-jevi poslova. */
  const selections = new Map<string, string[]>();

  dispatcher.register(archivePhotos, async ({ photo_ids }) => {
    const latest = await db
      .selectDistinctOn([jobs.photo_id], { id: jobs.id })
      .from(jobs)
      .where(and(inArray(jobs.photo_id, photo_ids), isNotNull(jobs.result_file_id)))
      .orderBy(jobs.photo_id, desc(jobs.finished_at));
    const missing = new Set(photo_ids).size - latest.length;
    if (latest.length === 0) return { url: null, files: 0, missing };
    const key = randomUUID();
    selections.set(
      key,
      latest.map((job) => job.id),
    );
    setTimeout(() => selections.delete(key), SELECTION_TTL_MS).unref();
    return { url: `${ARCHIVE_ROUTE}?selection=${key}`, files: latest.length, missing };
  });

  app.get<{ Querystring: { batch?: string; selection?: string } }>(
    ARCHIVE_ROUTE,
    async (request, reply) => {
      const { batch, selection = "" } = request.query;
      const results = batch
        ? await readResults(db, eq(jobs.batch_id, batch))
        : await readResults(db, inArray(jobs.id, selections.get(selection) ?? []));
      if (results.length === 0) {
        return reply.code(404).send({ message: "nema rezultata za preuzimanje" });
      }
      const { stream, size } = zip(results, files, (error) =>
        request.log.error({ err: error }, "ZIP je prekinut"),
      );
      return reply
        .header("content-type", "application/zip")
        .header("content-length", size)
        .header("content-disposition", `attachment; filename="${archiveName(new Date())}"`)
        .header("cache-control", "no-store")
        .send(stream);
    },
  );
}

const readResults = (db: Db, where: SQL) =>
  db
    .select({
      photo_id: jobs.photo_id,
      photo: photos.name,
      params: jobs.params,
      file_id: jobs.result_file_id,
      size: jobs.result_size_bytes,
      finished_at: jobs.finished_at,
    })
    .from(jobs)
    .innerJoin(photos, eq(photos.id, jobs.photo_id))
    .where(and(where, isNotNull(jobs.result_file_id)))
    .orderBy(asc(photos.name), asc(jobs.seq));

type Result = Awaited<ReturnType<typeof readResults>>[number];

/**
 * Slike su već sažete, pa se samo upisuju: zato je veličina poznata unapred i pregledač ume da
 * pokaže napredak. Fajl se otvara tek kad na njega dođe red.
 */
function zip(results: Result[], files: Files, onError: (error: unknown) => void) {
  const archive = new yazl.ZipFile();
  const stream = archive.outputStream as Readable;
  let current: Readable | undefined;
  const fail = (error: unknown) => {
    onError(error);
    // Veza se prekida, pa pregledač zna da ZIP nije ceo.
    stream.destroy(error instanceof Error ? error : new Error(String(error)));
  };
  archive.on("error", fail);
  stream.once("close", () => current?.destroy());

  const names = uniqueNames(results.map(({ photo, params }) => resultName(photo, params)));
  for (const [i, result] of results.entries()) {
    const options = {
      compress: false,
      size: result.size ?? 0,
      mtime: result.finished_at ?? new Date(),
    };
    archive.addReadStreamLazy(names[i] ?? "", options, (opened) => {
      files.open(resultFiles(result.photo_id), result.file_id ?? "").then((source) => {
        current = source;
        source.once("error", fail);
        if (stream.destroyed) source.destroy();
        else opened(null, source);
      }, fail);
    });
  }
  let size = 0;
  // `@types/yazl` ne zna da povratni poziv dobija veličinu.
  const onSize: (total?: number) => void = (total = 0) => {
    size = total;
  };
  archive.end(undefined, onSize);
  return { stream, size };
}

/** `uvecane-20261229-1914.zip`, po lokalnom vremenu servisa. */
function archiveName(now: Date): string {
  const [date, time] = now.toLocaleString("sv-SE").split(" ");
  return `uvecane-${date?.replaceAll("-", "")}-${time?.slice(0, 5).replace(":", "")}.zip`;
}
