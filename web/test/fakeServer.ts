import { resolve } from "node:path";
import { createDispatcher, loadRegistry, MemorySource } from "@jsudc/server";
import { PARAMS_ROUTE } from "@photo-enlarge/server/actions";
import type { Job } from "../src/jobs/jobs.ts";
import type { Photo } from "../src/photos/photos.ts";
import { schema } from "./harness.tsx";

interface Rows {
  photos: Photo[];
  jobs?: (Job & { batch_id: string })[];
}

type Handlers = Record<string, (payload: never) => unknown>;

/**
 * Pravi jsudc nad pravim `collections/`, sa redovima u memoriji umesto u bazi. `actions` glume
 * akcije servisa; `calls` pamti šta je pozvano.
 */
export function fakeServer({ photos, jobs = [] }: Rows, actions: Handlers = {}) {
  const rows: Record<string, { id: string }[]> = { photos, jobs };
  const registry = loadRegistry(
    resolve(import.meta.dirname, "../../collections"),
    ({ name, schema }) =>
      new MemorySource({
        schema,
        rows: (rows[name] ?? []).map(({ id, ...row }) => ({ ...row, __meta: { id } })),
      }),
  );
  const dispatcher = createDispatcher(registry, { log: console });
  const calls: [action: string, payload: unknown][] = [];
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url), "http://test").pathname;
    if (path === PARAMS_ROUTE) return Response.json(schema);
    const action = path.replace("/udc/", "");
    const payload = JSON.parse(String(init?.body));
    const handler = actions[action];
    if (!handler) {
      return Response.json(await dispatcher.dispatch({ kind: `udc.${action}`, id: "", payload }));
    }
    calls.push([action, payload]);
    const answer = handler(payload as never);
    return Response.json({ kind: `udc.${action}.ok`, id: "", payload: answer });
  };
  return { calls, fetch: fetch as typeof globalThis.fetch };
}
