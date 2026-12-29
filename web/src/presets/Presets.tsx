import { useUdcAllRows, useUdcDescribe, useUdcMutate } from "@jsudc/react";
import { Button, NativeSelect, Tip, useToast } from "@jsudc/react/ui";
import { Pencil, RotateCcw, Save, Trash2 } from "lucide-react";
import { useState } from "react";
import { complete, type Schema, sameValues, type Values } from "../params/schema.ts";
import { useText } from "../text/index.ts";
import { ConfirmDialog } from "../ui/ConfirmDialog.tsx";
import { useFailureToast } from "../ui/useFailureToast.ts";
import { NameDialog } from "./NameDialog.tsx";

interface Preset {
  id: string;
  name: string;
  params: Values;
}

interface Props {
  schema: Schema;
  values: Values;
  /** ID podešavanja iz kog su vrednosti učitane. */
  selected: string | null;
  onLoad: (values: Values, presetId: string | null) => void;
}

/** Izbor, čuvanje, preimenovanje i brisanje sačuvanih podešavanja. */
export function Presets({ schema, values, selected, onLoad }: Props) {
  const { t } = useText();
  const { toast } = useToast();
  const [dialog, setDialog] = useState<"save" | "rename" | "remove" | null>(null);
  const describe = useUdcDescribe("presets");
  const { rows } = useUdcAllRows({
    collection: "presets",
    sort: [{ field: "name", dir: "asc" }],
    capabilities: describe.data?.capabilities,
  });
  const mutation = useUdcMutate("presets");
  const onError = useFailureToast();

  const presets = rows.map(
    (row): Preset => ({
      id: row.__meta.id,
      name: String(row.name),
      params: row.params as Values,
    }),
  );
  const current = presets.find((preset) => preset.id === selected);
  const changed = current && !sameValues(schema, complete(schema, current.params), values);
  const named = (name: string) => presets.find((preset) => preset.name === name);
  const close = () => setDialog(null);

  function save(name: string) {
    const existing = named(name);
    mutation.mutate(
      existing
        ? { op: "update", id: existing.id, row: { params: values } }
        : { op: "insert", row: { name, params: values } },
      {
        onError,
        onSuccess: ({ row }) => {
          close();
          onLoad(values, row.__meta.id);
          toast({ variant: "success", title: t("PRESET_SAVED", { name }) });
        },
      },
    );
  }

  return (
    <section className="presets" aria-label={t("PRESETS")}>
      <div className="preset-row">
        <NativeSelect
          aria-label={t("PRESETS")}
          value={current?.id ?? ""}
          onChange={(event) => {
            const preset = presets.find(({ id }) => id === event.target.value);
            if (preset) onLoad(complete(schema, preset.params), preset.id);
          }}
        >
          <option value="" disabled>
            {t("PRESET_NONE")}
          </option>
          {presets.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </NativeSelect>
        <Tip label={t("PRESET_RENAME")}>
          <Button
            size="icon"
            variant="ghost"
            aria-label={t("PRESET_RENAME")}
            disabled={!current}
            onClick={() => setDialog("rename")}
          >
            <Pencil size={16} />
          </Button>
        </Tip>
        <Tip label={t("PRESET_REMOVE")}>
          <Button
            size="icon"
            variant="ghost"
            aria-label={t("PRESET_REMOVE")}
            disabled={!current}
            onClick={() => setDialog("remove")}
          >
            <Trash2 size={16} />
          </Button>
        </Tip>
      </div>
      {changed ? <p className="hint">{t("PRESET_CHANGED", { name: current.name })}</p> : null}
      <div className="preset-row">
        <Button size="sm" onClick={() => setDialog("save")}>
          <Save size={14} /> {t("PRESET_SAVE")}
        </Button>
        <Button size="sm" onClick={() => onLoad(complete(schema, {}), null)}>
          <RotateCcw size={14} /> {t("RESET")}
        </Button>
      </div>

      {dialog === "save" ? (
        <NameDialog
          title={t("PRESET_SAVE_TITLE")}
          initial={current?.name}
          action={(name) => t(named(name) ? "PRESET_REPLACE" : "PRESET_SAVE")}
          note={(name) => (named(name) ? { text: t("PRESET_REPLACES"), blocked: false } : null)}
          busy={mutation.isPending}
          onSubmit={save}
          onClose={close}
        />
      ) : null}
      {dialog === "rename" && current ? (
        <NameDialog
          title={t("PRESET_RENAME_TITLE")}
          initial={current.name}
          action={() => t("PRESET_RENAME")}
          note={(name) =>
            (named(name)?.id ?? current.id) === current.id
              ? null
              : { text: t("PRESET_TAKEN"), blocked: true }
          }
          busy={mutation.isPending}
          onSubmit={(name) =>
            mutation.mutate(
              { op: "update", id: current.id, row: { name } },
              { onError, onSuccess: close },
            )
          }
          onClose={close}
        />
      ) : null}
      {dialog === "remove" && current ? (
        <ConfirmDialog
          title={t("PRESET_REMOVE_TITLE", { name: current.name })}
          body={t("PRESET_REMOVE_BODY")}
          action={t("PRESET_REMOVE")}
          busy={mutation.isPending}
          onConfirm={() =>
            mutation.mutate({ op: "delete", id: current.id }, { onError, onSuccess: close })
          }
          onClose={close}
        />
      ) : null}
    </section>
  );
}
