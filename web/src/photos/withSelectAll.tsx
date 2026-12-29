import {
  fetchAllRows,
  type RendererDefinition,
  type RendererProps,
  useUdcClient,
} from "@jsudc/react";
import { Button } from "@jsudc/react/ui";
import { useState } from "react";
import { useText } from "../text/index.ts";
import { useFailureToast } from "../ui/useFailureToast.ts";

/**
 * Dodaje „Izaberi sve” iznad liste. Kartice nemaju svoje zaglavlje sa kvadratićem, a izbor drži
 * aplikacija, pa UdcDataView sam ne nudi izbor onoga što još nije učitano.
 */
export function withSelectAll(renderer: RendererDefinition): RendererDefinition {
  const Renderer = renderer.component;
  return {
    ...renderer,
    component: (props) => (
      <>
        {props.selection ? <SelectAll {...props} selection={props.selection} /> : null}
        <Renderer {...props} />
      </>
    ),
  };
}

type Props = RendererProps & { selection: NonNullable<RendererProps["selection"]> };

/** Bira sve što odgovara trenutnoj pretrazi i filteru, i ono što nije učitano. */
function SelectAll({ collection, filter, data, describe, selection }: Props) {
  const { t } = useText();
  const udc = useUdcClient();
  const onError = useFailureToast();
  const [busy, setBusy] = useState(false);
  const { total } = data;
  if (!total) return null;

  async function selectAll() {
    setBusy(true);
    try {
      const { rows } = await fetchAllRows(udc, {
        collection,
        filter,
        max: Number.POSITIVE_INFINITY,
        pageLimit: 200,
        cursor: describe.capabilities.paging?.includes("cursor") ?? false,
      });
      selection.setIds([...new Set([...selection.ids, ...rows.map((row) => row.__meta.id)])]);
    } catch (error) {
      onError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="select-all">
      <Button size="sm" disabled={busy} onClick={() => void selectAll()}>
        {t("SELECT_ALL", { count: total })}
      </Button>
      <span className="hint">{t("SELECT_HINT")}</span>
    </div>
  );
}
