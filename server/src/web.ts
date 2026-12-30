import { existsSync } from "node:fs";
import { join } from "node:path";
import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";

/** Putanje servisa: nepostojeća adresa ispod njih je greška, a ne strana aplikacije. */
const API = /^\/(udc|enlarge|vola|memento)(\/|$)/;
/** Putanja aplikacije nema tačku ni `@`, pa `/.env`, `/src/main.tsx` i `/@fs/…` ostaju 404. */
const APP_PATH = /^(\/[\w-]+)*\/?$/;

/**
 * Izgrađeni web (`make build`) sa istog porta kao i API. Samo za produkciju: u razvoju web služi
 * Vite. Dostupni su isključivo fajlovi koji su postojali u `root` pri startu.
 */
export async function serveWeb(app: FastifyInstance, root: string): Promise<void> {
  if (!existsSync(join(root, "index.html"))) {
    throw new Error(`Nema izgrađenog weba u ${root}: pokrenuti \`make build\``);
  }
  await app.register(fastifyStatic, {
    root,
    wildcard: false,
    cacheControl: false,
    setHeaders: (reply, path) => {
      // Vite u naziv fajla u assets/ upisuje heš sadržaja; index.html mora uvek da bude svež.
      const hashed = path.startsWith(join(root, "assets/"));
      reply.header("cache-control", hashed ? "public, max-age=31536000, immutable" : "no-cache");
    },
  });
  app.setNotFoundHandler((request, reply) => {
    const path = request.url.split("?", 1)[0] ?? "";
    const isPage = request.method === "GET" || request.method === "HEAD";
    if (isPage && APP_PATH.test(path) && !API.test(path)) return reply.sendFile("index.html");
    return reply.code(404).send({ error: "not_found" });
  });
}
