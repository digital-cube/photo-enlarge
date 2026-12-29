import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Size } from "./geometry.ts";

/**
 * Dekodirana slika. `levels[0]` je cela, a svaki sledeći nivo upola manji: umanjen prikaz se
 * crta iz nivoa bliskog veličini na ekranu, pa je brz i bez treperenja sitnih detalja.
 */
export interface Pixels extends Size {
  levels: ImageBitmap[];
}

/** Slika koja se više ne poredi ostaje u memoriji ovoliko, da povratak na nju bude trenutan. */
const KEEP_MS = 60_000;

/** Slika se preuzima i dekodira jednom; `progress` je 0–1, ili `null` dok nije poznat. */
export function usePixels(url: string | null) {
  const client = useQueryClient();
  const progressKey = ["pixels-progress", url];
  const { data = null, error } = useQuery({
    queryKey: ["pixels", url],
    queryFn: url
      ? ({ signal }) => load(url, signal, (part) => client.setQueryData(progressKey, part))
      : skipToken,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: KEEP_MS,
    retry: false,
  });
  const { data: progress = null } = useQuery<number>({
    queryKey: progressKey,
    queryFn: skipToken,
    gcTime: KEEP_MS,
  });
  return { pixels: data, progress, error };
}

async function load(url: string, signal: AbortSignal, onProgress: (part: number) => void) {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw new Error(`${url}: ${response.status}`);
  const total = Number(response.headers.get("content-length"));
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let loaded = 0;
  let shown = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    chunks.push(part.value);
    loaded += part.value.length;
    const percent = Math.floor((loaded / total) * 100);
    if (total > 0 && percent > shown) {
      shown = percent;
      onProgress(percent / 100);
    }
  }
  return decode(new Blob(chunks), signal);
}

function decode(blob: Blob, signal: AbortSignal): Promise<Pixels> {
  const worker = new Worker(new URL("./decode.worker.ts", import.meta.url), { type: "module" });
  const done = new Promise<Pixels>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<{ levels?: ImageBitmap[]; error?: string }>) => {
      const [full] = data.levels ?? [];
      if (!data.levels || !full) reject(new Error(data.error));
      else resolve({ width: full.width, height: full.height, levels: data.levels });
    };
    worker.onerror = (event) => reject(new Error(event.message));
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    worker.postMessage(blob);
  });
  return done.finally(() => worker.terminate());
}
