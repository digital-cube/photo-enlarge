import {
  useUdcAction,
  useUdcAllRows,
  useUdcChanges,
  useUdcClient,
  useUdcDescribe,
} from "@jsudc/react";
import {
  type BatchState,
  batchStatus,
  cancelBatch,
  createBatch,
  estimateBatch,
  listBatches,
  retryFailed,
} from "@photo-enlarge/server/actions";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { type Job, toJob } from "../jobs/jobs.ts";
import { type Photo, toPhoto } from "../photos/photos.ts";
import { useFailureToast } from "../ui/useFailureToast.ts";
import { useNow } from "../ui/useNow.ts";

export type { BatchState };

const BATCHES = ["batches"];
/** Napredak stiže i više puta u sekundi; stanje grupe se čita najviše ovoliko često. */
const REFRESH_MS = 300;

/** Osvežava stanja grupa kad se poslovi promene; vraća koliko često treba pitati dok toka nema. */
function useLiveBatches(): number | false {
  const queries = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const { live, fallbackPollMs } = useUdcChanges("jobs", () => {
    timer.current ??= setTimeout(() => {
      timer.current = undefined;
      void queries.invalidateQueries({ queryKey: BATCHES });
    }, REFRESH_MS);
  });
  // Promene dok je tok bio prekinut nisu stigle.
  useEffect(() => {
    if (live) void queries.invalidateQueries({ queryKey: BATCHES });
  }, [live, queries]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return fallbackPollMs;
}

export function useBatch(id: string) {
  const udc = useUdcClient();
  return useQuery({
    queryKey: [...BATCHES, "one", id],
    queryFn: ({ signal }) => udc.call(batchStatus, { batch_id: id }, { signal }),
    refetchInterval: useLiveBatches(),
  });
}

export function useBatches(limit: number) {
  const udc = useUdcClient();
  return useQuery({
    queryKey: [...BATCHES, "list", limit],
    queryFn: ({ signal }) => udc.call(listBatches, { limit }, { signal }),
    placeholderData: keepPreviousData,
    refetchInterval: useLiveBatches(),
  });
}

/** Poslovi grupe sa svojim fotografijama, po nazivu; osvežavaju se sami. */
export function useBatchJobs(batchId: string) {
  const describe = useUdcDescribe("jobs");
  const list = useUdcAllRows({
    collection: "jobs",
    filter: { field: "batch_id", op: "eq", value: batchId },
    capabilities: describe.data?.capabilities,
  });
  const jobs = useMemo(() => list.rows.map(toJob), [list.rows]);
  const photos = usePhotos(jobs.map((job) => job.photo_id));
  const byId = new Map(photos.photos.map((photo) => [photo.id, photo]));
  const rows = jobs.flatMap((job): { job: Job; photo: Photo }[] => {
    const photo = byId.get(job.photo_id);
    return photo ? [{ job, photo }] : [];
  });
  rows.sort((a, b) => byName(a.photo, b.photo) || a.job.id.localeCompare(b.job.id));
  return {
    rows,
    isLoading: list.isLoading || photos.isLoading,
    error: list.error ?? photos.error,
  };
}

const byName = (a: Photo, b: Photo) => a.name.localeCompare(b.name, undefined, { numeric: true });

/** Fotografije sa datim ID-jevima, po nazivu. Obrisane izostaju. */
export function usePhotos(ids: string[]) {
  const describe = useUdcDescribe("photos");
  const list = useUdcAllRows({
    collection: "photos",
    filter: { field: "id", op: "in", value: ids.toSorted() },
    capabilities: describe.data?.capabilities,
    enabled: ids.length > 0,
  });
  const photos = useMemo(() => list.rows.map(toPhoto).sort(byName), [list.rows]);
  return { photos, isLoading: list.isLoading, error: list.error };
}

export function useBatchActions() {
  const queries = useQueryClient();
  const options = {
    invalidates: ["jobs"],
    onError: useFailureToast(),
    onSettled: () => queries.invalidateQueries({ queryKey: BATCHES }),
  };
  return {
    create: useUdcAction(createBatch, options),
    cancel: useUdcAction(cancelBatch, options),
    retryFailed: useUdcAction(retryFailed, options),
  };
}

export function useEstimate(photoIds: string[], model: unknown, enabled: boolean) {
  const udc = useUdcClient();
  return useQuery({
    queryKey: ["estimate", model, photoIds],
    enabled,
    queryFn: ({ signal }) =>
      udc.call(estimateBatch, { photo_ids: photoIds, model: String(model) }, { signal }),
  });
}

/** Sekunde koliko grupa radi; `readAt` je kada je stanje pročitano. */
export function useActiveSeconds({ active_seconds, counts }: BatchState, readAt: number): number {
  const running = counts.running > 0;
  const now = useNow(running);
  return active_seconds + (running ? Math.max(0, now - readAt) / 1000 : 0);
}

export type Outcome = "running" | "queued" | "done" | "partial" | "failed" | "canceled" | "stopped";

/** Jedna reč za celu grupu. Neuspeh je važniji od otkazivanja, jer na njega treba reagovati. */
export function outcomeOf({ total, counts }: Pick<BatchState, "total" | "counts">): Outcome {
  if (counts.running > 0) return "running";
  if (counts.queued > 0) return "queued";
  if (counts.failed === total) return "failed";
  if (counts.failed > 0) return "partial";
  if (counts.canceled === total) return "canceled";
  return counts.canceled > 0 ? "stopped" : "done";
}

/** Procena zaokružena na grubo, da ne izgleda tačnije nego što jeste: 25 s, 4 min, 1 h 20 min. */
export function roughDuration(seconds: number): string {
  if (seconds < 55) return `${Math.max(5, Math.ceil(seconds / 5) * 5)} s`;
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const tens = Math.round(minutes / 10) * 10;
  const rest = tens % 60;
  return `${Math.floor(tens / 60)} h${rest ? ` ${rest} min` : ""}`;
}
