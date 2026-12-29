import { isUdcError } from "@jsudc/core";
import { useDateFormat } from "@jsudc/react";
import { Button, Spinner } from "@jsudc/react/ui";
import { batchArchiveUrl } from "@photo-enlarge/server/actions";
import { ArrowLeft, Ban, RotateCcw } from "lucide-react";
import { useState } from "react";
import { settingsName } from "../jobs/describe.ts";
import { JobStatus } from "../jobs/JobStatus.tsx";
import { type Job, resultUrl, useJobActions } from "../jobs/jobs.ts";
import { useParamsSchema } from "../params/schema.ts";
import { type Photo, photoUrl, thumbUrl } from "../photos/photos.ts";
import { useText } from "../text/index.ts";
import { ConfirmDialog } from "../ui/ConfirmDialog.tsx";
import { BatchSummary } from "./BatchSummary.tsx";
import { useBatch, useBatchActions, useBatchJobs } from "./batches.ts";

interface Props {
  id: string;
  onClose: () => void;
  onOpenPhoto: (photoId: string, job: Job) => void;
}

/** Jedna grupa: ukupno stanje i red po fotografiji, uživo. */
export function BatchScreen({ id, onClose, onOpenPhoto }: Props) {
  const { t, number } = useText();
  const { dateTime } = useDateFormat();
  const batch = useBatch(id);
  const { rows, isLoading, error } = useBatchJobs(id);
  const schema = useParamsSchema();
  const actions = useBatchActions();
  const jobActions = useJobActions();
  const [canceling, setCanceling] = useState(false);

  const back = (
    <Button variant="ghost" onClick={onClose}>
      <ArrowLeft size={16} /> {t("BACK_BATCHES")}
    </Button>
  );
  if (!batch.data) {
    const missing = isUdcError(batch.error) && batch.error.code === "not_found";
    return (
      <div className="screen-state">
        {missing ? (
          <p>{t("BATCH_MISSING")}</p>
        ) : batch.error ? (
          <>
            <p className="problem">
              {t("ACTION_FAILED")}: {batch.error.message}
            </p>
            <Button onClick={() => void batch.refetch()}>{t("RETRY_LOAD")}</Button>
          </>
        ) : (
          <Spinner aria-label={t("LOADING")} />
        )}
        {back}
      </div>
    );
  }

  const { counts, created_at, params, finished_at } = batch.data;
  const busy = jobActions.cancel.isPending || jobActions.retry.isPending;
  return (
    <div className="batch">
      <header className="photo-head">
        {back}
        <h1>{t("BATCH_TITLE", { time: dateTime(created_at) })}</h1>
        <p className="facts">{schema.data ? settingsName(schema.data, params, number) : null}</p>
        {finished_at === null ? (
          <Button onClick={() => setCanceling(true)}>
            <Ban size={16} /> {t("CANCEL_ALL")}
          </Button>
        ) : null}
        {counts.failed > 0 ? (
          <Button
            disabled={actions.retryFailed.isPending}
            onClick={() => actions.retryFailed.mutate({ batch_id: id })}
          >
            <RotateCcw size={16} /> {t("RETRY_FAILED", { count: counts.failed })}
          </Button>
        ) : null}
        {counts.done > 0 ? (
          <a className="button-link" href={batchArchiveUrl(id)} download>
            {t("DOWNLOAD_ZIP", { count: counts.done })}
          </a>
        ) : null}
      </header>
      <div className="batch-summary">
        <BatchSummary
          batch={batch.data}
          readAt={batch.dataUpdatedAt}
          concurrency={batch.data.concurrency}
        />
      </div>
      {error ? (
        <p className="problem batch-summary">
          {t("ACTION_FAILED")}: {error.message}
        </p>
      ) : isLoading ? (
        <div className="screen-state">
          <Spinner aria-label={t("LOADING")} />
        </div>
      ) : (
        <ul className="rows" aria-label={t("BATCH_PHOTOS")}>
          {rows.map(({ job, photo }) => (
            <BatchRow
              key={job.id}
              job={job}
              photo={photo}
              busy={busy}
              onOpen={() => onOpenPhoto(photo.id, job)}
              onCancel={() => jobActions.cancel.mutate({ id: job.id })}
              onRetry={() => jobActions.retry.mutate({ id: job.id })}
            />
          ))}
        </ul>
      )}
      {canceling ? (
        <ConfirmDialog
          title={t("CANCEL_ALL_TITLE")}
          body={t("CANCEL_ALL_BODY")}
          action={t("CANCEL_ALL")}
          busy={actions.cancel.isPending}
          onClose={() => setCanceling(false)}
          onConfirm={() =>
            actions.cancel.mutate({ batch_id: id }, { onSettled: () => setCanceling(false) })
          }
        />
      ) : null}
    </div>
  );
}

interface RowProps {
  job: Job;
  photo: Photo;
  busy: boolean;
  onOpen: () => void;
  onCancel: () => void;
  onRetry: () => void;
}

function BatchRow({ job, photo, busy, onOpen, onCancel, onRetry }: RowProps) {
  const { t } = useText();
  const download = resultUrl(job, { download: true });
  return (
    <li className="row" data-status={job.status}>
      <img src={thumbUrl(photoUrl(photo))} alt="" loading="lazy" />
      {/* Dugme je razvučeno preko celog reda (app.css), a ostale kontrole su iznad njega. */}
      <button type="button" className="row-name row-open" title={photo.name} onClick={onOpen}>
        {photo.name}
      </button>
      <span className="output-size">
        {job.result_width && job.result_height
          ? `${job.result_width} × ${job.result_height}`
          : `${photo.width} × ${photo.height}`}
      </span>
      <JobStatus job={job} busy={busy} onCancel={onCancel} onRetry={onRetry} />
      <span className="row-link">
        {download ? (
          <a className="button-link" href={download} download>
            {t("DOWNLOAD")}
          </a>
        ) : null}
      </span>
    </li>
  );
}
