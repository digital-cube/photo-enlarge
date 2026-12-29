import { Button, Progress } from "@jsudc/react/ui";
import { useText } from "../text/index.ts";
import { formatDuration, isActive, type Job, useElapsed } from "./jobs.ts";

interface Props {
  job: Job;
  busy: boolean;
  onCancel: () => void;
  onRetry: () => void;
}

/** Stanje jedne obrade: napredak dok traje, ishod kad se završi. */
export function JobStatus({ job, busy, onCancel, onRetry }: Props) {
  const { t, label, intlLocale } = useText();
  const elapsed = useElapsed(job);
  return (
    <div className="job-status" data-status={job.status}>
      <div className="job-line">
        <strong className="job-badge">{label("STATUS", job.status)}</strong>
        {job.status === "running" ? (
          <span className="job-detail">
            {job.progress}%{job.phase ? ` · ${label("PHASE", job.phase)}` : ""}
            {elapsed === null
              ? ""
              : ` · ${t("ELAPSED", { time: formatDuration(Math.floor(elapsed), intlLocale) })}`}
          </span>
        ) : null}
        {isActive(job) ? (
          <Button size="sm" disabled={busy} onClick={onCancel}>
            {t("CANCEL")}
          </Button>
        ) : null}
        {job.status === "failed" || job.status === "canceled" ? (
          <Button size="sm" disabled={busy} onClick={onRetry}>
            {t("RETRY")}
          </Button>
        ) : null}
      </div>
      {isActive(job) ? (
        <Progress
          aria-label={t("PROGRESS")}
          value={job.status === "queued" ? null : job.progress}
        />
      ) : null}
      {job.status === "failed" ? (
        <p className="problem" role="alert">
          {job.error}
        </p>
      ) : null}
    </div>
  );
}
