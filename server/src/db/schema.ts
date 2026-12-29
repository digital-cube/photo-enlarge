import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { PHOTO_FILES } from "../actions.ts";

// Kolone prate collections/<ime>/schema.json. ID-jevi i reference su `text`, jer jsudc
// tekstualna polja poredi uz COLLATE "C", što kolona tipa uuid ne podržava.

const id = () => text().primaryKey().default(sql`gen_random_uuid()::text`);
const rowVersion = () => integer().notNull().default(1);
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

export const photos = pgTable("photos", {
  id: id(),
  name: text().notNull(),
  file_id: text().notNull().unique(),
  width: integer().notNull(),
  height: integer().notNull(),
  format: text().notNull(),
  size_bytes: integer().notNull(),
  created_at: createdAt(),
  thumb_url: text().generatedAlwaysAs(
    sql.raw(
      `'/vola/files/${PHOTO_FILES.instanceType}/${PHOTO_FILES.instanceId}/' || file_id || '/thumb/512?crop=fit'`,
    ),
  ),
  row_version: rowVersion(),
});

export const presets = pgTable("presets", {
  id: id(),
  name: text().notNull().unique(),
  params: jsonb().$type<Record<string, unknown>>().notNull(),
  created_at: createdAt(),
  row_version: rowVersion(),
});

export const jobs = pgTable(
  "jobs",
  {
    id: id(),
    photo_id: text()
      .notNull()
      .references(() => photos.id, { onDelete: "cascade" }),
    params: jsonb().$type<Record<string, unknown>>().notNull(),
    /** Naziv sačuvanog podešavanja iz kog su uzeti parametri. */
    preset: text(),
    /** Zajednička oznaka poslova iz jednog zahteva; prazna za pojedinačan posao. */
    batch_id: text(),
    status: text().notNull().default("queued"),
    progress: integer().notNull().default(0),
    /** Šta procesor trenutno radi: load, upscale ili encode. */
    phase: text(),
    created_at: createdAt(),
    /** Kada je (poslednji put) stavljen u red; ponovni pokušaj ide na kraj reda. */
    queued_at: createdAt(),
    /** Redosled unutar iste grupe, čiji poslovi imaju isto `queued_at`. Nije u kolekciji. */
    seq: bigint({ mode: "number" }).generatedAlwaysAsIdentity(),
    started_at: timestamp({ withTimezone: true }),
    finished_at: timestamp({ withTimezone: true }),
    error: text(),
    result_file_id: text(),
    result_width: integer(),
    result_height: integer(),
    result_size_bytes: bigint({ mode: "number" }),
    /** Broj pokretanja. Obrada upisuje samo u svoj pokušaj, pa zakasneli upis ne dira sledeći. */
    attempt: integer().notNull().default(0),
    row_version: rowVersion(),
  },
  (t) => [
    index().on(t.status, t.queued_at, t.seq),
    index().on(t.batch_id),
    index().on(t.photo_id),
    check("jobs_status", sql`${t.status} in ('queued', 'running', 'done', 'failed', 'canceled')`),
    check("jobs_progress", sql`${t.progress} between 0 and 100`),
  ],
);
