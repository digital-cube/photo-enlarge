import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { UdcError } from "@jsudc/core";
import type { ChangeFeed } from "@jsudc/server";
import type { Db } from "@jsudc/server/postgres";
import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { FastifyBaseLogger } from "fastify";
import { PHOTO_FILES, resultFiles } from "../actions.ts";
import type { Activity, ActivityType } from "../activity.ts";
import { jobs, photos } from "../db/schema.ts";
import type { Files } from "../files.ts";
import type { Limits } from "./limits.ts";
import { resultName } from "./names.ts";
import { type Command, ProcessorError, type Progress, runProcessor } from "./processor.ts";

type Job = typeof jobs.$inferSelect;
type Photo = typeof photos.$inferSelect;

/** Jedna obrada u toku. Ne vodi se po ID-ju posla: otkazan pa ponovljen posao kratko ima dve. */
interface Run {
  jobId: string;
  photoId: string;
  abort: AbortController;
  done: Promise<void>;
}

/** Napredak se upisuje najviše ovoliko često, osim kada se promeni faza. */
const PROGRESS_INTERVAL_MS = 500;
const RETRY_AFTER_ERROR_MS = 5_000;

export interface QueueOptions {
  db: Db;
  files: Files;
  activity: Activity;
  changes: ChangeFeed;
  log: FastifyBaseLogger;
  command: Command;
  limits: Limits;
  /** Folder za privremene fajlove; pri startu se briše sve što je u njemu ostalo. */
  workDir: string;
}

/**
 * Red poslova. Stanje je u tabeli `jobs`, a ovde su samo obrade u toku. Svaka promena stanja je
 * jedan uslovni UPDATE, pa otkazivanje, kraj obrade i brisanje fotografije ne mogu da se sudare:
 * ko prvi upiše, taj važi.
 */
export class JobQueue {
  private readonly o: QueueOptions;
  private readonly runs = new Set<Run>();
  private filling: Promise<void> | undefined;
  private fillAgain = false;
  private closed = false;
  private retryTimer: NodeJS.Timeout | undefined;

  constructor(options: QueueOptions) {
    this.o = options;
  }

  /** Poslove koje je prethodni servis ostavio u obradi vraća na njihovo mesto u redu. */
  async recover(): Promise<void> {
    await rm(this.o.workDir, { recursive: true, force: true });
    await mkdir(this.o.workDir, { recursive: true });
    const recovered = await this.o.db
      .update(jobs)
      .set({ status: "queued", progress: 0, phase: null, started_at: null, ...touch })
      .where(eq(jobs.status, "running"))
      .returning({ id: jobs.id });
    if (recovered.length)
      this.o.log.info({ jobs: recovered.length }, "prekinuti poslovi su u redu");
  }

  /** Dodaje po jedan posao za svaku fotografiju, istim redom. */
  async add(
    photoIds: string[],
    values: Pick<Job, "params" | "preset"> & { batch_id?: string },
  ): Promise<string[]> {
    const found = await this.o.db.select().from(photos).where(inArray(photos.id, photoIds));
    const byId = new Map(found.map((photo) => [photo.id, photo]));
    const missing = photoIds.filter((id) => !byId.has(id));
    if (missing.length) {
      throw new UdcError("not_found", `fotografija ne postoji: ${missing.join(", ")}`);
    }
    const created = await this.o.db
      .insert(jobs)
      .values(photoIds.map((photo_id) => ({ ...values, photo_id })))
      .returning();
    this.notify("insert", created);
    // Pre pokretanja, da u dnevniku „u redu" uvek bude ispred „počelo".
    for (const job of created) await this.record("ENLARGE_QUEUED", job, byId.get(job.photo_id));
    this.wake();
    return created.map((job) => job.id);
  }

  async cancel(id: string): Promise<void> {
    if ((await this.cancelWhere(eq(jobs.id, id))) === 0) {
      throw await this.refusal(id, "posao je već završen");
    }
  }

  /** Vraća koliko je poslova otkazano; završeni ostaju kakvi jesu. */
  async cancelBatch(batchId: string): Promise<number> {
    return this.cancelWhere(eq(jobs.batch_id, batchId));
  }

  async retry(id: string): Promise<void> {
    if ((await this.retryWhere(eq(jobs.id, id), ["failed", "canceled"])) === 0) {
      throw await this.refusal(id, "ponoviti se može samo neuspeo ili otkazan posao");
    }
  }

  /** Vraća koliko je neuspelih poslova grupe vraćeno u red. */
  async retryFailed(batchId: string): Promise<number> {
    return this.retryWhere(eq(jobs.batch_id, batchId), ["failed"]);
  }

  /** Briše posao koji više ne čeka i ne radi, pa njegov rezultat. */
  async remove(id: string): Promise<void> {
    const [job] = await this.o.db
      .delete(jobs)
      .where(and(eq(jobs.id, id), notInArray(jobs.status, ["queued", "running"])))
      .returning();
    if (!job) throw await this.refusal(id, "posao prvo treba otkazati");
    this.notify("delete", [job]);
    if (job.result_file_id) {
      await this.o.files.remove(resultFiles(job.photo_id), job.result_file_id);
    }
  }

  /**
   * Briše fotografiju; poslove uz nju briše baza. Fajlovi idu posle reda: obrada koja baš tada
   * čuva rezultat više ne nalazi svoj posao, pa taj fajl briše sama.
   */
  async removePhoto(id: string): Promise<void> {
    const [photo] = await this.o.db.delete(photos).where(eq(photos.id, id)).returning();
    if (!photo) throw new UdcError("not_found", `fotografija ne postoji: ${id}`);
    for (const run of this.runs) if (run.photoId === id) run.abort.abort();
    void this.o.changes.notify("photos", { op: "delete", ids: [id] });
    void this.o.changes.notify("jobs", { op: "delete" });
    await this.o.files.remove(PHOTO_FILES, photo.file_id);
    await this.o.files.removeAll(resultFiles(id));
  }

  /** Popunjava slobodna mesta poslovima iz reda. */
  wake(): void {
    if (this.closed) return;
    this.fillAgain = true;
    this.filling ??= this.fill().finally(() => {
      this.filling = undefined;
      if (this.fillAgain) this.wake(); // stiglo baš dok se petlja završavala
    });
  }

  /** Prekida obrade i čeka da se ugase. Poslovi ostaju `running`, pa ih sledeći start vraća u red. */
  async close(): Promise<void> {
    this.closed = true;
    clearTimeout(this.retryTimer);
    await this.filling;
    for (const run of this.runs) run.abort.abort();
    await Promise.all([...this.runs].map((run) => run.done));
  }

  private async fill(): Promise<void> {
    try {
      while (this.fillAgain && !this.closed) {
        this.fillAgain = false;
        while (!this.closed && this.runs.size < this.o.limits.concurrency) {
          const job = await this.claim();
          if (!job) break;
          this.start(job);
        }
      }
    } catch (error) {
      this.fillAgain = false;
      this.o.log.error({ err: error }, "red poslova ne može da čita bazu");
      this.retryTimer = setTimeout(() => this.wake(), RETRY_AFTER_ERROR_MS);
    }
  }

  private async claim(): Promise<Job | undefined> {
    const next = this.o.db
      .select({ id: jobs.id })
      .from(jobs)
      .where(eq(jobs.status, "queued"))
      .orderBy(asc(jobs.queued_at), asc(jobs.seq))
      .limit(1)
      .for("update", { skipLocked: true });
    const [job] = await this.o.db
      .update(jobs)
      .set({
        status: "running",
        started_at: sql`now()`,
        attempt: sql`${jobs.attempt} + 1`,
        ...touch,
      })
      .where(eq(jobs.id, sql`(${next})`))
      .returning();
    return job;
  }

  private start(job: Job): void {
    const run: Run = {
      jobId: job.id,
      photoId: job.photo_id,
      abort: new AbortController(),
      done: Promise.resolve(),
    };
    this.runs.add(run);
    run.done = this.process(job, run.abort)
      .catch((error) => this.o.log.error({ err: error, job: job.id }, "ishod posla nije upisan"))
      .finally(() => {
        this.runs.delete(run);
        this.wake();
      });
  }

  /** Ceo tok jednog posla. Kad je prekinut, stanje je već upisao onaj ko ga je prekinuo. */
  private async process(job: Job, abort: AbortController): Promise<void> {
    const { files, workDir, log } = this.o;
    const { signal } = abort;
    let dir: string | undefined;
    try {
      this.notify("update", [job]);
      const photo = await this.photoOf(job);
      if (!photo) return;
      await this.record("ENLARGE_STARTED", job, photo);

      dir = await mkdtemp(join(workDir, "job-"));
      const input = join(dir, "input");
      const output = join(dir, "output");
      await files.download(PHOTO_FILES, photo.file_id, input, signal);
      const result = await runProcessor({
        command: this.o.command,
        dir,
        input,
        output,
        params: { ...job.params, threads: job.params.threads || this.o.limits.threadsPerJob },
        signal,
        onProgress: this.progressWriter(job, abort),
      });

      const owner = resultFiles(job.photo_id);
      const fileId = await files.upload(owner, output, resultName(photo.name, job.params));
      const done = await this.finish(job, {
        status: "done",
        progress: 100,
        result_file_id: fileId,
        result_width: result.width,
        result_height: result.height,
        result_size_bytes: result.bytes,
      });
      if (done) {
        await this.record("ENLARGE_FINISHED", done, photo, {
          width: result.width,
          height: result.height,
          duration_seconds: seconds(done),
          file_id: fileId,
        });
      } else {
        await files.remove(owner, fileId); // otkazan ili obrisan dok se rezultat čuvao
      }
    } catch (error) {
      if (signal.aborted) return;
      const message = error instanceof Error ? error.message : String(error);
      const known = error instanceof ProcessorError;
      log.warn({ err: error, job: job.id }, "obrada nije uspela");
      const failed = await this.finish(job, {
        status: "failed",
        error: known ? message : `Obrada nije uspela: ${message}`,
      });
      if (failed) await this.record("ENLARGE_FAILED", failed, undefined, { error: failed.error });
    } finally {
      if (dir) await rm(dir, { recursive: true, force: true });
    }
  }

  private progressWriter(job: Job, abort: AbortController) {
    let written = { phase: "", percent: -1, at: 0 };
    return async ({ phase, percent: exact }: Progress) => {
      const percent = Math.max(0, Math.min(100, Math.floor(exact)));
      if (phase === written.phase) {
        if (percent === written.percent) return;
        if (Date.now() - written.at < PROGRESS_INTERVAL_MS) return;
      }
      written = { phase, percent, at: Date.now() };
      const [current] = await this.o.db
        .update(jobs)
        .set({ progress: percent, phase, ...touch })
        .where(ownAttempt(job))
        .returning({ id: jobs.id });
      if (current) this.notify("update", [current]);
      else abort.abort(); // posao je u međuvremenu otkazan, ili je fotografija obrisana
    };
  }

  /** Upisuje ishod ako posao još pripada ovoj obradi. */
  private async finish(job: Job, values: Partial<Job>): Promise<Job | undefined> {
    const [row] = await this.o.db
      .update(jobs)
      .set({ ...values, phase: null, finished_at: sql`now()`, ...touch })
      .where(ownAttempt(job))
      .returning();
    if (row) this.notify("update", [row]);
    return row;
  }

  private async cancelWhere(which: ReturnType<typeof eq>): Promise<number> {
    const canceled = await this.o.db
      .update(jobs)
      .set({ status: "canceled", phase: null, finished_at: sql`now()`, ...touch })
      .where(and(which, inArray(jobs.status, ["queued", "running"])))
      .returning();
    const ids = new Set(canceled.map((job) => job.id));
    for (const run of this.runs) if (ids.has(run.jobId)) run.abort.abort();
    this.notify("update", canceled);
    for (const job of canceled) await this.record("ENLARGE_CANCELED", job);
    return canceled.length;
  }

  private async retryWhere(which: ReturnType<typeof eq>, from: string[]): Promise<number> {
    const retried = await this.o.db
      .update(jobs)
      .set({
        status: "queued",
        progress: 0,
        phase: null,
        error: null,
        queued_at: sql`now()`,
        started_at: null,
        finished_at: null,
        ...touch,
      })
      .where(and(which, inArray(jobs.status, from)))
      .returning();
    this.notify("update", retried);
    for (const job of retried) await this.record("ENLARGE_QUEUED", job);
    if (retried.length) this.wake();
    return retried.length;
  }

  private async refusal(id: string, reason: string): Promise<UdcError> {
    const [job] = await this.o.db.select({ status: jobs.status }).from(jobs).where(eq(jobs.id, id));
    return job
      ? new UdcError("validation_error", `${reason} (${job.status})`)
      : new UdcError("not_found", `posao ${id} ne postoji`);
  }

  private async photoOf(job: Job): Promise<Photo | undefined> {
    const [photo] = await this.o.db.select().from(photos).where(eq(photos.id, job.photo_id));
    return photo;
  }

  private async record(
    type: ActivityType,
    job: Job,
    photo?: Photo,
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    await this.o.activity.record(type, job.photo_id, {
      name: (photo ?? (await this.photoOf(job)))?.name ?? job.photo_id,
      job_id: job.id,
      batch_id: job.batch_id,
      model: job.params.model,
      scale: job.params.scale,
      ...extra,
    });
  }

  private notify(op: "insert" | "update" | "delete", rows: { id: string }[]): void {
    if (rows.length) void this.o.changes.notify("jobs", { op, ids: rows.map((row) => row.id) });
  }
}

/** Svaka izmena reda povećava verziju, kao što to radi jsudc. */
const touch = { row_version: sql`${jobs.row_version} + 1` };

const ownAttempt = (job: Job) =>
  and(eq(jobs.id, job.id), eq(jobs.status, "running"), eq(jobs.attempt, job.attempt));

const seconds = ({ started_at, finished_at }: Job) =>
  started_at && finished_at
    ? Math.round((finished_at.getTime() - started_at.getTime()) / 100) / 10
    : null;
