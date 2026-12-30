import { availableParallelism } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildApp } from "./app.ts";
import { readLimits } from "./jobs/limits.ts";

const {
  DATABASE_URL,
  HOST = "127.0.0.1",
  NODE_ENV,
  PORT = "4310",
  STORAGE_PATH = "var/storage",
} = process.env;
if (!DATABASE_URL) throw new Error("DATABASE_URL nije postavljen: pokrenuti `make env`");

const root = fileURLToPath(new URL("../../", import.meta.url));
const limits = readLimits(process.env, availableParallelism());
const app = await buildApp({
  databaseUrl: DATABASE_URL,
  storagePath: resolve(root, STORAGE_PATH),
  processor: [resolve(root, "processor/.venv/bin/enlarge")],
  limits,
  webRoot: NODE_ENV === "production" ? resolve(root, "web/dist") : undefined,
  logger: { level: process.env.LOG_LEVEL ?? "info" },
});
app.log.info(limits, "obrada fotografija");
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => void app.close().then(() => process.exit(0)));
}
await app.listen({ host: HOST, port: Number(PORT) });
