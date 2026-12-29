import { isUdcError } from "@jsudc/core";
import { useUrlSearchParams } from "@jsudc/react";
import { formatBytes } from "@jsudc/react/headless";
import { Button, Spinner, useToast } from "@jsudc/react/ui";
import { ArrowLeft, Play, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { CompareSlider, type Version } from "../compare/CompareSlider.tsx";
import { ORIGINAL, readVersions, resolveVersions, withVersions } from "../compare/state.ts";
import { settingsName } from "../jobs/describe.ts";
import { JobHistory } from "../jobs/JobHistory.tsx";
import { JobStatus } from "../jobs/JobStatus.tsx";
import { type Job, resultUrl, useJobActions, usePhotoJobs } from "../jobs/jobs.ts";
import { type Settings, SettingsPanel } from "../params/SettingsPanel.tsx";
import { complete, outputSize, problemOf, type Schema, useParamsSchema } from "../params/schema.ts";
import { useText } from "../text/index.ts";
import { type Photo, photoUrl, usePhoto } from "./photos.ts";
import { RemovePhotoDialog } from "./RemovePhotoDialog.tsx";

interface Props {
  settings: Settings;
  onSettings: (settings: Settings) => void;
  /** Kuda vodi dugme za povratak. */
  backLabel: string;
  onClose: () => void;
}

export function PhotoScreen({ id, ...props }: Props & { id: string }) {
  const { t } = useText();
  const photo = usePhoto(id);
  const schema = useParamsSchema();
  if (photo.data && schema.data) {
    return <Workspace {...props} photo={photo.data} schema={schema.data} />;
  }
  const missing = isUdcError(photo.error) && photo.error.code === "not_found";
  const error = photo.error ?? schema.error;
  return (
    <div className="screen-state">
      {missing ? (
        <p>{t("PHOTO_MISSING")}</p>
      ) : error ? (
        <>
          <p className="problem">
            {photo.error ? t("ACTION_FAILED") : t("PARAMS_FAILED")}: {error.message}
          </p>
          <Button onClick={() => void (photo.error ? photo : schema).refetch()}>
            {t("RETRY_LOAD")}
          </Button>
        </>
      ) : (
        <Spinner aria-label={t("LOADING")} />
      )}
      <Button onClick={props.onClose}>
        <ArrowLeft size={16} /> {props.backLabel}
      </Button>
    </div>
  );
}

function Workspace({
  photo,
  schema,
  settings,
  onSettings,
  backLabel,
  onClose,
}: Props & { photo: Photo; schema: Schema }) {
  const { t, number, intlLocale } = useText();
  const { toast } = useToast();
  const [search, setSearch] = useUrlSearchParams();
  const history = usePhotoJobs(photo.id);
  const actions = useJobActions();
  const [removing, setRemoving] = useState(false);

  const values = complete(schema, settings.values);
  const invalid = schema.params.filter((param) => problemOf(param, values[param.name]));
  const output = outputSize(photo, values.scale);
  const latest = history.jobs[0];
  const download = latest && resultUrl(latest, { download: true });

  const original: Version = {
    id: ORIGINAL,
    name: t("ORIGINAL"),
    url: photoUrl(photo),
    size: photo,
  };
  const results = history.jobs.flatMap((job): Version[] => {
    const url = resultUrl(job);
    if (!url || !job.result_width || !job.result_height) return [];
    const size = { width: job.result_width, height: job.result_height };
    return [
      { id: job.id, name: settingsName(schema, job.params, number), url, size, at: job.queued_at },
    ];
  });
  const asked = readVersions(search);
  const shown = resolveVersions(
    asked,
    results.map(({ id }) => id),
  );
  const choose = (left: string, right: string) =>
    setSearch((current) => withVersions(current, { left, right }), { replace: true });
  const show = (job: Job) =>
    choose(shown?.left === job.id ? ORIGINAL : (shown?.left ?? ORIGINAL), job.id);

  // Prikazano se odmah upisuje u adresu: nova obrada tada ne menja ono što se upravo gleda.
  const settled = asked.left === shown?.left && asked.right === shown?.right;
  useEffect(() => {
    if (shown && !settled) choose(shown.left, shown.right);
  });

  return (
    <div className="workspace">
      <div className="main">
        <header className="photo-head">
          <Button variant="ghost" onClick={onClose}>
            <ArrowLeft size={16} /> {backLabel}
          </Button>
          <h1 title={photo.name}>{photo.name}</h1>
          <p className="facts">
            {photo.width} × {photo.height} · {photo.format.toUpperCase()} ·{" "}
            {formatBytes(photo.size_bytes, intlLocale)}
          </p>
          <Button variant="ghost" onClick={() => setRemoving(true)}>
            <Trash2 size={16} /> {t("PHOTO_REMOVE")}
          </Button>
        </header>
        <CompareSlider
          original={original}
          results={results}
          shown={shown}
          onChoose={({ left, right }) => choose(left, right)}
        />
        {history.error ? (
          <p className="problem">
            {t("HISTORY_FAILED")}: {history.error.message}
          </p>
        ) : (
          <JobHistory
            jobs={history.jobs}
            schema={schema}
            actions={actions}
            shownIds={shown ? [shown.left, shown.right] : []}
            onShow={show}
            onLoadParams={(job) => {
              onSettings({ values: complete(schema, job.params), presetId: null });
              toast({ variant: "success", title: t("PARAMS_LOADED") });
            }}
          />
        )}
      </div>

      <SettingsPanel schema={schema} values={values} settings={settings} onSettings={onSettings}>
        {output ? (
          <p className="output-size">
            {t("OUTPUT_SIZE")}: {photo.width} × {photo.height} →{" "}
            <strong>
              {output.width} × {output.height}
            </strong>
          </p>
        ) : null}
        {invalid.length > 0 ? (
          <p className="problem">
            {t("FIX_FIRST", { names: invalid.map((param) => param.title).join(", ") })}
          </p>
        ) : null}
        <Button
          variant="primary"
          disabled={invalid.length > 0 || actions.create.isPending}
          onClick={() => actions.create.mutate({ photo_id: photo.id, params: values })}
        >
          <Play size={16} /> {t("START")}
        </Button>
        {latest ? (
          <JobStatus
            job={latest}
            busy={actions.cancel.isPending || actions.retry.isPending}
            onCancel={() => actions.cancel.mutate({ id: latest.id })}
            onRetry={() => actions.retry.mutate({ id: latest.id })}
          />
        ) : null}
        {latest && download ? (
          <div className="job-buttons">
            <Button size="sm" onClick={() => show(latest)}>
              {t("SHOW")}
            </Button>
            <a className="button-link" href={download} download>
              {t("DOWNLOAD")}
            </a>
          </div>
        ) : null}
      </SettingsPanel>
      {removing ? (
        <RemovePhotoDialog photo={photo} onClose={() => setRemoving(false)} onRemoved={onClose} />
      ) : null}
    </div>
  );
}
