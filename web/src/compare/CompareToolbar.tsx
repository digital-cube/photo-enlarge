import { useDateFormat } from "@jsudc/react";
import { NativeSelect, Segmented, Tip } from "@jsudc/react/ui";
import { ZoomIn } from "lucide-react";
import { useText } from "../text/index.ts";
import type { Version } from "./CompareSlider.tsx";
import { type CompareState, LENS, MAGNIFY, type Stretch, type Versions } from "./state.ts";

export type Side = keyof Versions;
export const SIDES = ["left", "right"] as const;
export const HOLD_KEYS = { left: "A", right: "B" } as const;

interface ChoiceProps {
  options: Version[];
  shown: Versions;
  onChoose: (side: Side, id: string) => void;
  onWhole: (side: Side | null) => void;
}

/** Šta se poredi, i dugmad koja dok su pritisnuta prikazuju samo jednu sliku. */
export function VersionChoice({ options, shown, onChoose, onWhole }: ChoiceProps) {
  const { t } = useText();
  const { dateTime } = useDateFormat();
  return (
    <div className="compare-bar">
      {SIDES.map((side) => (
        <div key={side} className="compare-side">
          <NativeSelect
            aria-label={t(`COMPARE_${side}`)}
            value={shown[side]}
            onChange={(event) => onChoose(side, event.target.value)}
          >
            {options.map(({ id, name, at }) => (
              <option key={id} value={id}>
                {at ? `${name} (${dateTime(at)})` : name}
              </option>
            ))}
          </NativeSelect>
          <Tip label={t("WHOLE_HINT", { key: HOLD_KEYS[side] })}>
            <button
              type="button"
              className="compare-button"
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                onWhole(side);
              }}
              onLostPointerCapture={() => onWhole(null)}
              onKeyDown={(event) => {
                if (event.key === " " || event.key === "Enter") onWhole(side);
              }}
              onKeyUp={() => onWhole(null)}
              onBlur={() => onWhole(null)}
            >
              {t(`WHOLE_${side}`)} <kbd>{HOLD_KEYS[side]}</kbd>
            </button>
          </Tip>
        </div>
      ))}
    </div>
  );
}

const ZOOMS = ["1", "2", "4"] as const;

interface ViewProps {
  state: CompareState;
  zoom: number;
  /** Ima li slike koja se razvlači na veličinu veće. */
  stretches: boolean;
  onZoom: (zoom: number | null) => void;
  onLoupe: () => void;
  onChange: (change: Partial<CompareState>) => void;
}

export function ViewControls({ state, zoom, stretches, onZoom, onLoupe, onChange }: ViewProps) {
  const { t } = useText();
  const chosen = state.view === null ? "fit" : (ZOOMS.find((it) => Number(it) === zoom) ?? "");
  return (
    <div className="compare-bar">
      <output className="zoom-now" aria-label={t("ZOOM")}>
        {Math.round(zoom * 100)}%
      </output>
      <Segmented<string>
        aria-label={t("ZOOM")}
        value={chosen}
        onChange={(value) => onZoom(value === "fit" ? null : Number(value))}
        options={[
          { value: "fit", label: t("ZOOM_FIT") },
          ...ZOOMS.map((value) => ({ value, label: `${Number(value) * 100}%` })),
        ]}
      />
      {stretches ? (
        <Tip label={t("STRETCH")}>
          <span>
            <Segmented<Stretch>
              aria-label={t("STRETCH")}
              value={state.stretch}
              onChange={(stretch) => onChange({ stretch })}
              options={[
                { value: "smooth", label: t("STRETCH_smooth") },
                { value: "pixels", label: t("STRETCH_pixels") },
              ]}
            />
          </span>
        </Tip>
      ) : null}
      <Tip label={t("LOUPE_HINT")}>
        <button
          type="button"
          className="compare-button"
          aria-pressed={state.loupe}
          onClick={onLoupe}
        >
          <ZoomIn size={14} /> {t("LOUPE")} <kbd>L</kbd>
        </button>
      </Tip>
      {state.loupe ? (
        <>
          <Segmented<string>
            aria-label={t("LOUPE_MAGNIFY")}
            value={String(state.magnify)}
            onChange={(value) => onChange({ magnify: Number(value) })}
            options={MAGNIFY.map((value) => ({ value: String(value), label: `${value}×` }))}
          />
          <Tip label={t("LOUPE_SIZE")}>
            <input
              type="range"
              aria-label={t("LOUPE_SIZE")}
              min={LENS.min}
              max={LENS.max}
              step={LENS.step}
              value={state.lens}
              onChange={(event) => onChange({ lens: event.target.valueAsNumber })}
            />
          </Tip>
          <span className="hint">{t(state.pin ? "LOUPE_PINNED" : "LOUPE_FREE")}</span>
        </>
      ) : null}
    </div>
  );
}
