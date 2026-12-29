import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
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
  params: jsonb().notNull(),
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
    params: jsonb().notNull(),
    status: text().notNull().default("queued"),
    progress: integer().notNull().default(0),
    created_at: createdAt(),
    started_at: timestamp({ withTimezone: true }),
    finished_at: timestamp({ withTimezone: true }),
    error: text(),
    result_file_id: text(),
    row_version: rowVersion(),
  },
  (t) => [
    index().on(t.status, t.created_at),
    check("jobs_status", sql`${t.status} in ('queued', 'running', 'done', 'failed', 'cancelled')`),
    check("jobs_progress", sql`${t.progress} between 0 and 100`),
  ],
);
