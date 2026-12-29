import { UdcError } from "@jsudc/core";
import type { Db } from "@jsudc/server/postgres";
import { and, desc, eq, inArray, isNotNull, type SQL, sql } from "drizzle-orm";
import type { BatchState } from "../actions.ts";
import { jobs, photos } from "../db/schema.ts";

/** Iz koliko se poslednjih obrada istim modelom procenjuje trajanje. */
const ESTIMATE_SAMPLE = 20;

export async function readBatch(db: Db, batchId: string): Promise<BatchState> {
  const [batch] = await select(db, eq(jobs.batch_id, batchId), 1);
  if (!batch) throw new UdcError("not_found", `grupa ${batchId} ne postoji`);
  return batch;
}

/** Najnovija prva. */
export const readBatches = (db: Db, limit: number) => select(db, isNotNull(jobs.batch_id), limit);

export async function countBatches(db: Db): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`count(distinct ${jobs.batch_id})::int` })
    .from(jobs);
  return row?.total ?? 0;
}

async function select(db: Db, where: SQL, limit: number): Promise<BatchState[]> {
  const count = (status: string) =>
    sql<number>`(count(*) filter (where ${jobs.status} = ${status}))::int`;
  const created = sql<Date>`min(${jobs.created_at})`.mapWith(jobs.created_at);
  const rows = await db
    .select({
      batch_id: sql<string>`${jobs.batch_id}`,
      params: sql<Record<string, unknown>>`(array_agg(${jobs.params}))[1]`,
      preset: sql<string | null>`min(${jobs.preset})`,
      total: sql<number>`count(*)::int`,
      queued: count("queued"),
      running: count("running"),
      done: count("done"),
      failed: count("failed"),
      canceled: count("canceled"),
      progress: sql<number>`coalesce(round(avg(
        case when ${jobs.status} in ('queued', 'running') then ${jobs.progress} else 100 end
      ), 1), 0)::float8`,
      created_at: created,
      started_at: sql<Date | null>`min(${jobs.started_at})`.mapWith(jobs.started_at),
      finished_at: sql<Date | null>`max(${jobs.finished_at})`.mapWith(jobs.finished_at),
      // Unija intervala: poslovi koji su radili istovremeno se ne sabiraju. `greatest` jer je
      // now() početak ovog upita, a posao koji baš tada kreće ume da ima kasniji started_at.
      active_seconds: sql<number>`coalesce((
        select extract(epoch from sum(upper(span) - lower(span)))
        from unnest(range_agg(tstzrange(${jobs.started_at}, greatest(${jobs.started_at}, coalesce(${jobs.finished_at}, now()))))
          filter (where ${jobs.started_at} is not null)) as span
      ), 0)::float8`,
    })
    .from(jobs)
    .where(where)
    .groupBy(jobs.batch_id)
    .orderBy(desc(created))
    .limit(limit);
  return rows.map(({ queued, running, done, failed, canceled, ...row }) => ({
    ...row,
    counts: { queued, running, done, failed, canceled },
    created_at: row.created_at.toISOString(),
    started_at: row.started_at?.toISOString() ?? null,
    finished_at: queued + running > 0 ? null : (row.finished_at?.toISOString() ?? null),
  }));
}

/**
 * Trajanje zavisi od modela i broja piksela originala: mreža uvek radi nad originalom, a faktor
 * menja samo završno skaliranje i upis (docs/benchmarks.md).
 */
export async function estimate(db: Db, photoIds: string[], model: string, concurrency: number) {
  const pixels = sql<number>`(${photos.width}::float8 * ${photos.height})`;
  const recent = db
    .select({
      seconds: sql<number>`extract(epoch from ${jobs.finished_at} - ${jobs.started_at})`.as(
        "seconds",
      ),
      pixels: pixels.as("pixels"),
    })
    .from(jobs)
    .innerJoin(photos, eq(photos.id, jobs.photo_id))
    .where(and(eq(jobs.status, "done"), eq(sql`${jobs.params}->>'model'`, model)))
    .orderBy(desc(jobs.finished_at))
    .limit(ESTIMATE_SAMPLE)
    .as("recent");
  const [[history], [active], wanted] = await Promise.all([
    db
      .select({
        based_on: sql<number>`count(*)::int`,
        perPixel: sql<number | null>`(sum(${recent.seconds}) / sum(${recent.pixels}))::float8`,
      })
      .from(recent),
    db
      .select({ ahead: sql<number>`count(*)::int` })
      .from(jobs)
      .where(inArray(jobs.status, ["queued", "running"])),
    db.select({ id: photos.id, pixels }).from(photos).where(inArray(photos.id, photoIds)),
  ]);
  const perPixel = history?.perPixel ?? null;
  const sizes = new Map(wanted.map((photo) => [photo.id, photo.pixels]));
  const durations = photoIds.map((id) => (sizes.get(id) ?? 0) * (perPixel ?? 0));
  return {
    seconds: perPixel === null ? null : makespan(durations, concurrency),
    based_on: history?.based_on ?? 0,
    ahead: active?.ahead ?? 0,
  };
}

/** Kad se završi poslednji, ako svaki sledeći posao dobija prvo slobodno mesto. */
export function makespan(durations: number[], places: number): number {
  const busyUntil: number[] = Array(places).fill(0);
  for (const duration of durations) {
    const next = busyUntil.indexOf(Math.min(...busyUntil));
    busyUntil[next] = (busyUntil[next] ?? 0) + duration;
  }
  return Math.max(...busyUntil);
}
