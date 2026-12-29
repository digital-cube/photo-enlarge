import { Button, Spinner } from "@jsudc/react/ui";
import { MAX_BATCH } from "@photo-enlarge/server/actions";
import { ArrowLeft, Play } from "lucide-react";
import { type Settings, SettingsPanel } from "../params/SettingsPanel.tsx";
import { complete, outputSize, problemOf, useParamsSchema } from "../params/schema.ts";
import { photoUrl, thumbUrl } from "../photos/photos.ts";
import { useText } from "../text/index.ts";
import { roughDuration, useBatchActions, useEstimate, usePhotos } from "./batches.ts";

interface Props {
  photoIds: string[];
  settings: Settings;
  onSettings: (settings: Settings) => void;
  onClose: () => void;
  onStarted: (batchId: string) => void;
}

/** Pregled pre pokretanja: koje fotografije, u koje dimenzije, i koliko će otprilike trajati. */
export function RunScreen({ photoIds, settings, onSettings, onClose, onStarted }: Props) {
  const { t } = useText();
  const { photos, isLoading, error } = usePhotos(photoIds);
  const schema = useParamsSchema();
  const actions = useBatchActions();

  const values = schema.data ? complete(schema.data, settings.values) : {};
  const invalid = schema.data?.params.filter((param) => problemOf(param, values[param.name])) ?? [];
  const ids = photos.map((photo) => photo.id);
  const tooMany = ids.length > MAX_BATCH;
  const ready = ids.length > 0 && !tooMany;
  const estimate = useEstimate(ids, values.model, ready && schema.data !== undefined);
  const model = schema.data?.models.find(({ id }) => id === values.model)?.title;

  const problem = error ?? schema.error;
  if (problem || !schema.data || isLoading) {
    return (
      <div className="screen-state">
        {problem ? (
          <p className="problem">
            {t("ACTION_FAILED")}: {problem.message}
          </p>
        ) : (
          <Spinner aria-label={t("LOADING")} />
        )}
        <Button onClick={onClose}>
          <ArrowLeft size={16} /> {t("BACK")}
        </Button>
      </div>
    );
  }

  return (
    <div className="workspace">
      <div className="main">
        <header className="photo-head">
          <Button variant="ghost" onClick={onClose}>
            <ArrowLeft size={16} /> {t("BACK")}
          </Button>
          <h1>{t("RUN_TITLE", { n: photos.length })}</h1>
        </header>
        <ul className="rows" aria-label={t("RUN_PHOTOS")}>
          {photos.map((photo) => {
            const output = outputSize(photo, values.scale);
            return (
              <li key={photo.id} className="row">
                <img src={thumbUrl(photoUrl(photo))} alt="" loading="lazy" />
                <span className="row-name" title={photo.name}>
                  {photo.name}
                </span>
                <span className="output-size">
                  {photo.width} × {photo.height}
                  {output ? (
                    <>
                      {" → "}
                      <strong>
                        {output.width} × {output.height}
                      </strong>
                    </>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      <SettingsPanel
        schema={schema.data}
        values={values}
        settings={settings}
        onSettings={onSettings}
      >
        {tooMany ? (
          <p className="problem">{t("RUN_TOO_MANY", { max: MAX_BATCH })}</p>
        ) : (
          <div role="status">{estimateText()}</div>
        )}
        {invalid.length > 0 ? (
          <p className="problem">
            {t("FIX_FIRST", { names: invalid.map((param) => param.title).join(", ") })}
          </p>
        ) : null}
        <Button
          variant="primary"
          disabled={!ready || invalid.length > 0 || actions.create.isPending}
          onClick={() =>
            actions.create.mutate(
              { photo_ids: ids, params: values },
              { onSuccess: ({ batch_id }) => onStarted(batch_id) },
            )
          }
        >
          <Play size={16} /> {t("RUN_START", { n: photos.length })}
        </Button>
      </SettingsPanel>
    </div>
  );

  function estimateText() {
    if (estimate.error) return <p className="hint">{t("ESTIMATE_FAILED")}</p>;
    if (!estimate.data) return <p className="hint">{t("ESTIMATE_LOADING")}</p>;
    const { seconds, based_on, ahead, concurrency } = estimate.data;
    return (
      <>
        {seconds === null ? (
          <p className="hint">{t("ESTIMATE_NONE", { model: model ?? String(values.model) })}</p>
        ) : (
          <>
            <p className="output-size">
              {t("ESTIMATE")}: <strong>{t("ABOUT", { time: roughDuration(seconds) })}</strong>
            </p>
            <p className="hint">{t("ESTIMATE_BASIS", { n: based_on, concurrency })}</p>
          </>
        )}
        {ahead > 0 ? <p className="hint">{t("ESTIMATE_AHEAD", { n: ahead })}</p> : null}
      </>
    );
  }
}
