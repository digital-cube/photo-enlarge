import { useDateFormat } from "@jsudc/react";
import { formatBytes } from "@jsudc/react/headless";
import { Button } from "@jsudc/react/ui";
import { useState } from "react";
import { applies, isNumeric, type Param, type Schema } from "../params/schema.ts";
import { useText } from "../text/index.ts";
import { ConfirmDialog } from "../ui/ConfirmDialog.tsx";
import { JobStatus } from "./JobStatus.tsx";
import { formatDuration, isActive, type Job, resultUrl, type useJobActions } from "./jobs.ts";

interface Props {
  jobs: Job[];
  schema: Schema;
  actions: ReturnType<typeof useJobActions>;
  /** Obrada čiji je rezultat trenutno na ekranu. */
  shownId: string | null;
  onShow: (job: Job) => void;
  onLoadParams: (job: Job) => void;
}

export function JobHistory({ jobs, schema, actions, shownId, onShow, onLoadParams }: Props) {
  const { t } = useText();
  const [removing, setRemoving] = useState<Job | null>(null);
  return (
    <section className="history" aria-label={t("HISTORY")}>
      <h2>{t("HISTORY")}</h2>
      {jobs.length === 0 ? <p className="hint">{t("HISTORY_EMPTY")}</p> : null}
      <ul>
        {jobs.map((job) => (
          <HistoryItem
            key={job.id}
            job={job}
            schema={schema}
            actions={actions}
            shown={job.id === shownId}
            onShow={() => onShow(job)}
            onLoadParams={() => onLoadParams(job)}
            onRemove={() => setRemoving(job)}
          />
        ))}
      </ul>
      {removing ? (
        <ConfirmDialog
          title={t("JOB_REMOVE_TITLE")}
          body={t("JOB_REMOVE_BODY")}
          action={t("JOB_REMOVE")}
          busy={actions.remove.isPending}
          onClose={() => setRemoving(null)}
          onConfirm={() =>
            actions.remove.mutate({ id: removing.id }, { onSuccess: () => setRemoving(null) })
          }
        />
      ) : null}
    </section>
  );
}

interface ItemProps {
  job: Job;
  schema: Schema;
  actions: Props["actions"];
  shown: boolean;
  onShow: () => void;
  onLoadParams: () => void;
  onRemove: () => void;
}

function HistoryItem({ job, schema, actions, shown, onShow, onLoadParams, onRemove }: ItemProps) {
  const { t, number, intlLocale } = useText();
  const { dateTime } = useDateFormat();
  const download = resultUrl(job, { download: true });

  const text = (param: Param) => {
    const value = job.params[param.name];
    if (isNumeric(param) && typeof value === "number") return number(value);
    return param.options?.find((option) => option.value === value)?.title ?? String(value);
  };
  const given = schema.params.filter(({ name }) => name in job.params);
  // Ukratko: glavni parametri i ono što je u naprednim promenjeno.
  const main = given.filter(
    (param) =>
      applies(param, job.params) && (!param.advanced || job.params[param.name] !== param.default),
  );
  const facts = [
    dateTime(job.queued_at),
    job.duration_seconds !== null && job.status === "done"
      ? formatDuration(job.duration_seconds, intlLocale)
      : null,
    job.result_width && job.result_height ? `${job.result_width} × ${job.result_height}` : null,
    job.result_size_bytes ? formatBytes(job.result_size_bytes, intlLocale) : null,
  ].filter((fact) => fact !== null);

  return (
    <li className="history-item" data-shown={shown}>
      <JobStatus
        job={job}
        busy={actions.cancel.isPending || actions.retry.isPending}
        onCancel={() => actions.cancel.mutate({ id: job.id })}
        onRetry={() => actions.retry.mutate({ id: job.id })}
      />
      <p className="facts">{facts.join(" · ")}</p>
      <p className="hint">{main.map((param) => `${param.title}: ${text(param)}`).join(" · ")}</p>
      <details>
        <summary>{t("ALL_PARAMS")}</summary>
        <dl className="all-params">
          {given.map((param) => (
            <div key={param.name}>
              <dt>{param.title}</dt>
              <dd>{text(param)}</dd>
            </div>
          ))}
        </dl>
      </details>
      <div className="job-buttons">
        {download ? (
          <>
            <Button size="sm" disabled={shown} onClick={onShow}>
              {t("SHOW")}
            </Button>
            <a className="button-link" href={download} download>
              {t("DOWNLOAD")}
            </a>
          </>
        ) : null}
        <Button size="sm" onClick={onLoadParams}>
          {t("LOAD_PARAMS")}
        </Button>
        {isActive(job) ? null : (
          <Button size="sm" variant="ghost" onClick={onRemove}>
            {t("JOB_REMOVE")}
          </Button>
        )}
      </div>
    </li>
  );
}
