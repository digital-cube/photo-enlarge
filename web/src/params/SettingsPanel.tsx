import type { ReactNode } from "react";
import { Presets } from "../presets/Presets.tsx";
import { useText } from "../text/index.ts";
import { ParamsPanel } from "./ParamsPanel.tsx";
import type { Schema, Values } from "./schema.ts";

/** Sadržaj panela; živi iznad ekrana, pa ostaje isti kad se otvori druga fotografija ili grupa. */
export interface Settings {
  values: Values;
  presetId: string | null;
}

interface Props {
  schema: Schema;
  /** Vrednosti svih parametara (`complete`). */
  values: Values;
  settings: Settings;
  onSettings: (settings: Settings) => void;
  /** Deo za pokretanje, uvek vidljiv na dnu. */
  children: ReactNode;
}

/** Desni panel: sačuvana podešavanja, parametri i pokretanje. */
export function SettingsPanel({ schema, values, settings, onSettings, children }: Props) {
  const { t } = useText();
  return (
    <aside className="panel" aria-label={t("PARAMS")}>
      <div className="panel-scroll">
        <h2>{t("PARAMS")}</h2>
        <Presets
          schema={schema}
          values={values}
          selected={settings.presetId}
          onLoad={(next, presetId) => onSettings({ values: next, presetId })}
        />
        <ParamsPanel
          schema={schema}
          values={values}
          onChange={(next) => onSettings({ ...settings, values: next })}
        />
      </div>
      <div className="panel-run">{children}</div>
    </aside>
  );
}
