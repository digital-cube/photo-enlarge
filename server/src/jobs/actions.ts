import { randomUUID } from "node:crypto";
import { UdcError } from "@jsudc/core";
import type { Dispatcher } from "@jsudc/server";
import type { Db } from "@jsudc/server/postgres";
import { eq } from "drizzle-orm";
import {
  batchStatus,
  cancelBatch,
  cancelJob,
  createBatch,
  createJob,
  estimateBatch,
  listBatches,
  removeJob,
  removePhoto,
  retryFailed,
  retryJob,
} from "../actions.ts";
import { presets } from "../db/schema.ts";
import { countBatches, estimate, readBatch, readBatches } from "./batches.ts";
import type { ProcessorSchema } from "./processor.ts";
import type { JobQueue } from "./queue.ts";

export interface JobActionsDeps {
  db: Db;
  queue: JobQueue;
  /** Koliko obrada najviše radi istovremeno. */
  concurrency: number;
  schema: () => Promise<ProcessorSchema>;
}

export function registerJobActions(dispatcher: Dispatcher, deps: JobActionsDeps) {
  const { db, queue, concurrency, schema } = deps;

  /** Svi parametri sa vrednostima, da se na poslu i kasnije vidi čime je rezultat nastao. */
  async function settings(request: { params?: Record<string, unknown>; preset?: string }) {
    const { preset = null } = request;
    let given = request.params ?? {};
    if (preset !== null) {
      const [saved] = await db.select().from(presets).where(eq(presets.name, preset));
      if (!saved) throw new UdcError("not_found", `podešavanje „${preset}” ne postoji`);
      given = saved.params;
    }
    const defaults = (await schema()).params.map((param) => [param.name, param.default]);
    return { preset, params: { ...Object.fromEntries(defaults), ...given } };
  }

  dispatcher.register(createJob, async (request) => {
    const [id] = await queue.add([request.photo_id], await settings(request));
    if (!id) throw new Error("posao nije upisan");
    return { id };
  });

  dispatcher.register(createBatch, async (request) => {
    const batch_id = randomUUID();
    const ids = await queue.add(request.photo_ids, { ...(await settings(request)), batch_id });
    return { batch_id, ids };
  });

  dispatcher.register(cancelJob, async ({ id }) => {
    await queue.cancel(id);
    return {};
  });

  dispatcher.register(cancelBatch, async ({ batch_id }) => {
    const canceled = await queue.cancelBatch(batch_id);
    if (canceled === 0) await readBatch(db, batch_id); // nepostojeća grupa je greška
    return { canceled };
  });

  dispatcher.register(retryJob, async ({ id }) => {
    await queue.retry(id);
    return {};
  });

  dispatcher.register(removeJob, async ({ id }) => {
    await queue.remove(id);
    return {};
  });

  dispatcher.register(removePhoto, async ({ id }) => {
    await queue.removePhoto(id);
    return {};
  });

  dispatcher.register(retryFailed, async ({ batch_id }) => {
    const retried = await queue.retryFailed(batch_id);
    if (retried === 0) await readBatch(db, batch_id);
    return { retried };
  });

  dispatcher.register(batchStatus, async ({ batch_id }) => ({
    ...(await readBatch(db, batch_id)),
    concurrency,
  }));

  dispatcher.register(listBatches, async ({ limit }) => {
    const [batches, total] = await Promise.all([readBatches(db, limit), countBatches(db)]);
    return { batches, total };
  });

  dispatcher.register(estimateBatch, async ({ photo_ids, model }) => ({
    ...(await estimate(db, photo_ids, model, concurrency)),
    concurrency,
  }));
}
