import type { Row } from "@jsudc/core";
import { useUdcAction, useUdcAllRows, useUdcDescribe } from "@jsudc/react";
import {
  cancelJob,
  createJob,
  removeJob,
  resultFiles,
  retryJob,
} from "@photo-enlarge/server/actions";
import { useEffect, useMemo, useState } from "react";
import type { Values } from "../params/schema.ts";
import { fileUrl } from "../photos/photos.ts";
import { useFailureToast } from "../ui/useFailureToast.ts";

/** Red kolekcije `jobs` (collections/jobs/schema.json). */
export interface Job {
  id: string;
  photo_id: string;
  status: "queued" | "running" | "done" | "failed" | "canceled";
  progress: number;
  phase: string | null;
  params: Values;
  queued_at: string;
  started_at: string | null;
  duration_seconds: number | null;
  error: string | null;
  result_file_id: string | null;
  result_width: number | null;
  result_height: number | null;
  result_size_bytes: number | null;
}

export const isActive = ({ status }: Job) => status === "queued" || status === "running";

export const resultUrl = (job: Job, options?: { download: boolean }) =>
  job.result_file_id ? fileUrl(resultFiles(job.photo_id), job.result_file_id, options) : null;

/** Sve obrade fotografije, poslednja pokrenuta prva; osvežavaju se same dok obrada traje. */
export function usePhotoJobs(photoId: string) {
  const describe = useUdcDescribe("jobs");
  const list = useUdcAllRows({
    collection: "jobs",
    filter: { field: "photo_id", op: "eq", value: photoId },
    sort: [{ field: "queued_at", dir: "desc" }],
    capabilities: describe.data?.capabilities,
  });
  const jobs = useMemo(() => list.rows.map(toJob), [list.rows]);
  return { ...list, jobs };
}

const toJob = (row: Row) => ({ ...row, id: row.__meta.id }) as unknown as Job;

export function useJobActions() {
  const onError = useFailureToast();
  const options = { invalidates: ["jobs"], onError };
  return {
    create: useUdcAction(createJob, options),
    cancel: useUdcAction(cancelJob, options),
    retry: useUdcAction(retryJob, options),
    remove: useUdcAction(removeJob, options),
  };
}

/** Sekunde od početka obrade; broji dok je posao u toku. */
export function useElapsed(job: Job): number | null {
  const running = job.status === "running" && job.started_at !== null;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  if (!running || job.started_at === null) return null;
  return Math.max(0, (now - Date.parse(job.started_at)) / 1000);
}

/** `8,4 s`, `1:05`, `1:02:07`. */
export function formatDuration(seconds: number, intlLocale: string): string {
  if (seconds < 59.95) {
    return `${new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 1 }).format(seconds)} s`;
  }
  const whole = Math.round(seconds);
  const parts = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60];
  if (parts[0] === 0) parts.shift();
  return parts.map((part, i) => (i === 0 ? part : String(part).padStart(2, "0"))).join(":");
}
