import { fileURLToPath } from "node:url";
import { MIGRATIONS_FOLDER as MEMENTO_MIGRATIONS } from "@jsmemento/server";
import { MIGRATIONS_FOLDER as VOLA_MIGRATIONS } from "@vol-a/server";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type pg from "pg";

const APP_MIGRATIONS = fileURLToPath(new URL("../../drizzle", import.meta.url));

/**
 * Migracije sva tri dela u jednoj bazi. `runMigrations()` iz vola i memento paketa se namerno
 * NE koristi: oba pišu u istu tabelu `drizzle.__drizzle_migrations`, a drizzle primenjuje samo
 * migracije novije od poslednje upisane, pa bi jedan paket preskakao migracije drugog. Zato
 * svaki deo ovde ima svoju tabelu.
 */
export async function runAllMigrations(pool: pg.Pool): Promise<void> {
  const db = drizzle(pool);
  await migrate(db, { migrationsFolder: VOLA_MIGRATIONS, migrationsTable: "vola_migrations" });
  await migrate(db, {
    migrationsFolder: MEMENTO_MIGRATIONS,
    migrationsTable: "memento_migrations",
  });
  await migrate(db, { migrationsFolder: APP_MIGRATIONS, migrationsTable: "app_migrations" });
}
