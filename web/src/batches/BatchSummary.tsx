import { Progress } from "@jsudc/react/ui";
import { formatDuration } from "../jobs/jobs.ts";
import { useText } from "../text/index.ts";
import { type BatchState, outcomeOf, useActiveSeconds } from "./batches.ts";

interface Props {
  batch: BatchState;
  /** Kada je stanje pročitano. */
  readAt: number;
  /** Koliko obrada servis najviše radi istovremeno. */
  concurrency?: number;
}

/** Ishod ili napredak cele grupe, brojevi i vreme. */
export function BatchSummary({ batch, readAt, concurrency }: Props) {
  const { t, label, intlLocale } = useText();
  const { counts, total } = batch;
  const outcome = outcomeOf(batch);
  const active = outcome === "running" || outcome === "queued";
  const seconds = useActiveSeconds(batch, readAt);
  const facts = [
    t("COUNT_DONE", { done: counts.done, total }),
    counts.failed ? t("COUNT_FAILED", { count: counts.failed }) : null,
    counts.canceled ? t("COUNT_CANCELED", { count: counts.canceled }) : null,
    active && concurrency !== undefined
      ? t("COUNT_RUNNING", { count: counts.running, max: concurrency })
      : null,
    seconds > 0
      ? t(active ? "ELAPSED" : "TOOK", {
          time: formatDuration(active ? Math.floor(seconds) : seconds, intlLocale),
        })
      : null,
  ].filter((fact) => fact !== null);
  return (
    <div className="job-status" data-status={outcome}>
      <div className="job-line">
        <strong className="job-badge">{label("BATCH", outcome)}</strong>
        <span className="job-detail">{facts.join(" · ")}</span>
      </div>
      {active ? <Progress aria-label={t("BATCH_PROGRESS")} value={batch.progress} /> : null}
    </div>
  );
}
