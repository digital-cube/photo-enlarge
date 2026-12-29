/// <reference lib="webworker" />

// Dekodira sliku i pravi umanjene nivoe van glavne niti: za 25 megapiksela to traje dovoljno
// dugo da bi klizač i lupa zastali.

const SMALLEST_LEVEL = 512;

self.onmessage = async ({ data }: MessageEvent<Blob>) => {
  // Greška iz async funkcije ne stiže do `worker.onerror`, pa se šalje kao poruka.
  try {
    let level = await createImageBitmap(data);
    const levels = [level];
    while (Math.max(level.width, level.height) > SMALLEST_LEVEL) {
      level = await createImageBitmap(level, {
        resizeWidth: Math.ceil(level.width / 2),
        resizeHeight: Math.ceil(level.height / 2),
        resizeQuality: "medium",
      });
      levels.push(level);
    }
    self.postMessage({ levels }, levels);
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
