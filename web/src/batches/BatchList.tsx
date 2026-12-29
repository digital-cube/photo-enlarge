import { useDateFormat } from "@jsudc/react";
import { Button, Spinner } from "@jsudc/react/ui";
import { useState } from "react";
import { settingsName } from "../jobs/describe.ts";
import { useParamsSchema } from "../params/schema.ts";
import { useText } from "../text/index.ts";
import { BatchSummary } from "./BatchSummary.tsx";
import { useBatches } from "./batches.ts";

const PAGE = 30;

/** Sve grupe, najnovija prva. */
export function BatchList({ onOpen }: { onOpen: (batchId: string) => void }) {
  const { t, number } = useText();
  const { dateTime } = useDateFormat();
  const [limit, setLimit] = useState(PAGE);
  const { data, error, dataUpdatedAt, refetch } = useBatches(limit);
  const schema = useParamsSchema();
  if (!data) {
    return (
      <div className="screen-state">
        {error ? (
          <>
            <p className="problem">
              {t("ACTION_FAILED")}: {error.message}
            </p>
            <Button onClick={() => void refetch()}>{t("RETRY_LOAD")}</Button>
          </>
        ) : (
          <Spinner aria-label={t("LOADING")} />
        )}
      </div>
    );
  }
  return (
    <div className="batch">
      {data.total === 0 ? <p className="screen-state">{t("BATCHES_EMPTY")}</p> : null}
      <ul className="rows" aria-label={t("BATCHES")}>
        {data.batches.map((batch) => (
          <li key={batch.batch_id} className="row batch-row">
            <button
              type="button"
              className="row-name row-open"
              onClick={() => onOpen(batch.batch_id)}
            >
              {dateTime(batch.created_at)}
            </button>
            <span className="facts">
              {schema.data ? settingsName(schema.data, batch.params, number) : null}
            </span>
            <BatchSummary batch={batch} readAt={dataUpdatedAt} />
          </li>
        ))}
      </ul>
      {data.total > data.batches.length ? (
        <Button className="more" onClick={() => setLimit(limit + PAGE)}>
          {t("BATCHES_MORE", { count: data.total - data.batches.length })}
        </Button>
      ) : null}
    </div>
  );
}
