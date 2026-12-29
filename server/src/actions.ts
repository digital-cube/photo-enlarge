import { defineHostAction } from "@jsudc/core";
import { z } from "zod";

// Deli se sa web aplikacijom: ovde sme samo ono što radi i u pregledaču.

/** Sve fotografije su u jednoj vola instanci; `photos.thumb_url` u bazi koristi istu putanju. */
export const PHOTO_FILES = {
  instanceType: "photos",
  instanceId: "00000000-0000-4000-8000-000000000001",
} as const;

/** Formati koje čita procesor, kako ih zove `sharp`. */
export const PHOTO_FORMATS = ["webp", "jpeg", "png"] as const;

/** Upisuje već poslat vola fajl u kolekciju `photos`; dimenzije i format čita iz same slike. */
export const addPhoto = defineHostAction({
  name: "photos.add",
  request: z.object({ file_id: z.uuid() }),
  response: z.object({ id: z.string() }),
});

/** Briše fotografiju, njene obrade i sve njihove fajlove; obrada u toku se prekida. */
export const removePhoto = defineHostAction({
  name: "photos.remove",
  request: z.object({ id: z.string() }),
  response: z.object({}),
});

/** Rezultati jedne fotografije su u zasebnoj vola instanci, sa ID-jem fotografije. */
export const resultFiles = (photoId: string) => ({ instanceType: "results", instanceId: photoId });

/** `GET`: modeli i šema parametara, tačno kako ih daje `enlarge describe`. */
export const PARAMS_ROUTE = "/enlarge/params";

/**
 * Parametri obrade: ili `params`, ili naziv sačuvanog podešavanja. Šta nije zadato dobija
 * podrazumevanu vrednost. Vrednosti proverava procesor, pa loš parametar daje neuspeo posao.
 */
const settings = {
  params: z.record(z.string(), z.unknown()).optional(),
  preset: z.string().min(1).optional(),
};
const oneSource = (value: { params?: unknown; preset?: unknown }) =>
  value.params === undefined || value.preset === undefined;
const ONE_SOURCE = "zadati ili params ili preset, ne oba";

/** Najviše fotografija u jednoj grupi. */
export const MAX_BATCH = 500;

export const createJob = defineHostAction({
  name: "jobs.create",
  request: z.object({ photo_id: z.string(), ...settings }).refine(oneSource, ONE_SOURCE),
  response: z.object({ id: z.string() }),
});

/** Po jedan posao za svaku fotografiju, sa istim parametrima i zajedničkom oznakom grupe. */
export const createBatch = defineHostAction({
  name: "jobs.create_batch",
  request: z
    .object({ photo_ids: z.array(z.string()).min(1).max(MAX_BATCH), ...settings })
    .refine(oneSource, ONE_SOURCE)
    .refine(({ photo_ids }) => new Set(photo_ids).size === photo_ids.length, {
      message: "ista fotografija je navedena više puta",
    }),
  response: z.object({ batch_id: z.string(), ids: z.array(z.string()) }),
});

/** Otkazuje posao koji čeka ili radi. */
export const cancelJob = defineHostAction({
  name: "jobs.cancel",
  request: z.object({ id: z.string() }),
  response: z.object({}),
});

/** Otkazuje sve što u grupi čeka ili radi; vraća koliko je poslova otkazano. */
export const cancelBatch = defineHostAction({
  name: "jobs.cancel_batch",
  request: z.object({ batch_id: z.string() }),
  response: z.object({ canceled: z.number().int() }),
});

/** Vraća neuspeo ili otkazan posao na kraj reda. */
export const retryJob = defineHostAction({
  name: "jobs.retry",
  request: z.object({ id: z.string() }),
  response: z.object({}),
});

/** Briše završen, neuspeo ili otkazan posao, zajedno sa rezultatom. */
export const removeJob = defineHostAction({
  name: "jobs.remove",
  request: z.object({ id: z.string() }),
  response: z.object({}),
});

/** Vraća u red sve neuspele poslove grupe; otkazani ostaju otkazani. */
export const retryFailed = defineHostAction({
  name: "jobs.retry_failed",
  request: z.object({ batch_id: z.string() }),
  response: z.object({ retried: z.number().int() }),
});

const batchState = z.object({
  batch_id: z.string(),
  /** Isti za sve poslove grupe. */
  params: z.record(z.string(), z.unknown()),
  preset: z.string().nullable(),
  total: z.number().int(),
  counts: z.object({
    queued: z.number().int(),
    running: z.number().int(),
    done: z.number().int(),
    failed: z.number().int(),
    canceled: z.number().int(),
  }),
  /** Prosek po poslovima, 0–100; neuspeli i otkazani se računaju kao završeni. */
  progress: z.number(),
  created_at: z.iso.datetime(),
  started_at: z.iso.datetime().nullable(),
  /** `null` dok bar jedan posao čeka ili radi. */
  finished_at: z.iso.datetime().nullable(),
  /** Koliko dugo je bar jedan posao grupe radio; pauza pre ponavljanja se ne računa. */
  active_seconds: z.number(),
});
export type BatchState = z.infer<typeof batchState>;

/** Zbirno stanje grupe. Pojedinačne poslove daje `list` nad `jobs`, uz filter po `batch_id`. */
export const batchStatus = defineHostAction({
  name: "jobs.batch",
  request: z.object({ batch_id: z.string() }),
  /** `concurrency`: koliko obrada servis najviše radi istovremeno. */
  response: batchState.extend({ concurrency: z.number().int() }),
});

/** Poslednjih `limit` grupa, najnovija prva; `total` je broj svih. */
export const listBatches = defineHostAction({
  name: "jobs.batches",
  request: z.object({ limit: z.number().int().min(1).max(1000) }),
  response: z.object({ batches: z.array(batchState), total: z.number().int() }),
});

/** Gruba procena trajanja grupe, iz poslednjih završenih obrada istim modelom. */
export const estimateBatch = defineHostAction({
  name: "jobs.estimate",
  request: z.object({ photo_ids: z.array(z.string()).min(1).max(MAX_BATCH), model: z.string() }),
  response: z.object({
    /** `null` kad tim modelom još ništa nije završeno. Čekanje na `ahead` nije uračunato. */
    seconds: z.number().nullable(),
    /** Iz koliko obrada je procena. */
    based_on: z.number().int(),
    /** Koliko poslova već čeka ili radi. */
    ahead: z.number().int(),
    concurrency: z.number().int(),
  }),
});

/** `GET ?batch=<id>` ili `?selection=<oznaka>`: ZIP sa rezultatima, kao tok. */
export const ARCHIVE_ROUTE = "/enlarge/results.zip";
export const batchArchiveUrl = (batchId: string) =>
  `${ARCHIVE_ROUTE}?batch=${encodeURIComponent(batchId)}`;

/**
 * Priprema ZIP sa poslednjim rezultatom svake navedene fotografije. ID-jeva ume da bude previše
 * za adresu, pa ih servis kratko pamti, a `url` nosi samo oznaku.
 */
export const archivePhotos = defineHostAction({
  name: "photos.archive",
  request: z.object({ photo_ids: z.array(z.string()).min(1) }),
  response: z.object({
    /** `null` kad nijedna fotografija nema rezultat. */
    url: z.string().nullable(),
    files: z.number().int(),
    /** Fotografije bez rezultata. */
    missing: z.number().int(),
  }),
});
