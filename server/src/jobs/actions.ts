import { randomUUID } from "node:crypto";
import { UdcError } from "@jsudc/core";
import type { Dispatcher } from "@jsudc/server";
import type { Db } from "@jsudc/server/postgres";
import { eq, sql } from "drizzle-orm";
import {
  batchStatus,
  cancelBatch,
  cancelJob,
  createBatch,
  createJob,
  removeJob,
  removePhoto,
  retryJob,
} from "../actions.ts";
import { jobs, presets } from "../db/schema.ts";
import type { ProcessorSchema } from "./processor.ts";
import type { JobQueue } from "./queue.ts";

export interface JobActionsDeps {
  db: Db;
  queue: JobQueue;
  schema: () => Promise<ProcessorSchema>;
}

export function registerJobActions(dispatcher: Dispatcher, { db, queue, schema }: JobActionsDeps) {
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

  dispatcher.register(batchStatus, ({ batch_id }) => readBatch(db, batch_id));
}

async function readBatch(db: Db, batchId: string) {
  const count = (status: string) =>
    sql<number>`(count(*) filter (where ${jobs.status} = ${status}))::int`;
  const [row] = await db
    .select({
      total: sql<number>`count(*)::int`,
      queued: count("queued"),
      running: count("running"),
      done: count("done"),
      failed: count("failed"),
      canceled: count("canceled"),
      progress: sql<number>`coalesce(round(avg(
        case when ${jobs.status} in ('queued', 'running') then ${jobs.progress} else 100 end
      ), 1), 0)::float8`,
      created_at: sql<Date>`min(${jobs.created_at})`.mapWith(jobs.created_at),
      started_at: sql<Date | null>`min(${jobs.started_at})`.mapWith(jobs.started_at),
      finished_at: sql<Date | null>`max(${jobs.finished_at})`.mapWith(jobs.finished_at),
    })
    .from(jobs)
    .where(eq(jobs.batch_id, batchId));
  if (!row?.total) throw new UdcError("not_found", `grupa ${batchId} ne postoji`);
  const { queued, running, done, failed, canceled } = row;
  return {
    total: row.total,
    counts: { queued, running, done, failed, canceled },
    progress: row.progress,
    created_at: row.created_at.toISOString(),
    started_at: row.started_at?.toISOString() ?? null,
    finished_at: queued + running > 0 ? null : (row.finished_at?.toISOString() ?? null),
  };
}
