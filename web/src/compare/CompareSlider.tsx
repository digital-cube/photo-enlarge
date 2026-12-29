import { useUrlSearchParams } from "@jsudc/react";
import { Spinner } from "@jsudc/react/ui";
import { ChevronsLeftRight } from "lucide-react";
import { type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { thumbUrl } from "../photos/photos.ts";
import { useText } from "../text/index.ts";
import { HOLD_KEYS, SIDES, type Side, VersionChoice, ViewControls } from "./CompareToolbar.tsx";
import {
  frameOf,
  moveBy,
  type Placement,
  type Point,
  pixelOf,
  place,
  type Scene,
  type Size,
  splitAt,
  splitByKey,
  splitX,
  toImage,
  zoomAt,
  zoomOf,
} from "./geometry.ts";
import { Loupe } from "./Loupe.tsx";
import { type Layer, paint } from "./paint.ts";
import { usePixels } from "./pixels.ts";
import { type CompareState, choose, readState, type Versions, withState } from "./state.ts";
import { useStage } from "./useStage.ts";

/** Slika koja može da se poredi: original ili rezultat obrade. */
export interface Version {
  id: string;
  name: string;
  url: string;
  size: Size;
  /** Kad je obrada zadata; razlikuje dve sa istim parametrima. */
  at?: string;
}

interface Props {
  original: Version;
  /** Obrade sa rezultatom, najnovija prva. */
  results: Version[];
  /** `null` dok nema nijedne obrade: tada se gleda samo original. */
  shown: Versions | null;
  onChoose: (versions: Versions) => void;
}

/** Pomeraj ispod ovoga (CSS pikseli) je klik, a ne prevlačenje. */
const CLICK = 4;
const URL_DELAY_MS = 300;

/**
 * Dve slike na istom mestu, podeljene klizačem, sa zajedničkim zumom i lupom. Slike se
 * dekodiraju jednom (`usePixels`), a svaka promena samo ponovo crta vidljivi deo.
 */
export function CompareSlider({ original, results, shown, onChoose }: Props) {
  const { t } = useText();
  const [search, setSearch] = useUrlSearchParams();
  const [state, setState] = useState(() => readState(search));
  const change = (part: Partial<CompareState>) => setState((now) => ({ ...now, ...part }));
  const [whole, setWhole] = useState<Side | null>(null);
  const [cursor, setCursor] = useState<Point | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const divider = useRef<HTMLDivElement>(null);
  const drag = useRef<{ from: Point; start: Placement; moved: boolean } | null>(null);
  const { stage, ratio } = useStage(area);

  const options = [original, ...results];
  const version = (id: string | undefined) => options.find((option) => option.id === id) ?? null;
  const left = useLayer(shown ? version(shown.left) : original);
  const right = useLayer(version(shown?.right));

  const { width, height } = original.size;
  const frame = frameOf(original.size, ...[left, right].flatMap((it) => (it ? [it.size] : [])));
  const scene = useMemo(
    (): Scene => ({
      stage,
      original: { width, height },
      frame: { width: frame.width, height: frame.height },
    }),
    [stage, width, height, frame.width, frame.height],
  );
  const placement = useMemo(() => place(scene, state.view), [scene, state.view]);
  const zoom = zoomOf(scene, placement);
  const ready = stage.width > 0 && stage.height > 0;

  const atSplit = splitX(stage, placement, state.split);
  const x = !right || whole === "left" ? stage.width : whole === "right" ? 0 : atSplit;

  useLayoutEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, scene.stage.width, scene.stage.height);
    if (left) paint(context, left, placement, { from: 0, to: x }, scene.frame, state.stretch);
    if (right) {
      const area = { from: x, to: scene.stage.width };
      paint(context, right, placement, area, scene.frame, state.stretch);
    }
  }, [scene, placement, left, right, x, state.stretch]);

  // U adresu tek kad se pomeranje smiri: pregledači ograničavaju broj upisa.
  useEffect(() => {
    const timer = setTimeout(
      () => setSearch((current) => withState(current, state), { replace: true }),
      URL_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [state, setSearch]);

  // React točkić sluša pasivno, pa ne bi mogao da spreči pomeranje strane.
  useEffect(() => {
    const element = area.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const point = pointOf(event, element, ratio);
      const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      const factor = Math.exp(-event.deltaY * lines * (event.ctrlKey ? 0.01 : 0.002));
      setState((now) => {
        const from = place(scene, now.view);
        return { ...now, view: zoomAt(scene, from, point, zoomOf(scene, from) * factor) };
      });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [scene, ratio]);

  const toggleLoupe = () => setState((now) => ({ ...now, loupe: !now.loupe, pin: null }));

  const comparing = right !== null;
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || busy(event, root.current)) return;
      const key = event.key.toLowerCase();
      const side = SIDES.find((it) => HOLD_KEYS[it].toLowerCase() === key);
      if (side && comparing) setWhole(side);
      else if (key === "l") event.repeat || toggleLoupe();
      else if (key === "escape") {
        setState((now) => (now.pin ? { ...now, pin: null } : { ...now, loupe: false }));
      } else return;
      event.preventDefault(); // slovo inače menja izbor u padajućem spisku
    };
    const release = () => setWhole(null);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", release);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", release);
    };
  });

  const point = (event: PointerEvent) => pointOf(event, area.current as HTMLElement, ratio);
  const onImage = (at: Point) => {
    const spot = toImage(placement, at, original.size);
    return pixelOf(spot, original.size) ? spot : null;
  };

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { from: point(event), start: placement, moved: false };
    divider.current?.focus({ preventScroll: true });
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const at = point(event);
    setCursor(at);
    const current = drag.current;
    if (!current) return;
    const dx = at.x - current.from.x;
    const dy = at.y - current.from.y;
    current.moved ||= Math.hypot(dx, dy) > CLICK * ratio;
    if (current.moved) change({ view: moveBy(scene, current.start, dx, dy) });
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const clicked = drag.current && !drag.current.moved;
    drag.current = null;
    if (clicked && state.loupe) change({ pin: state.pin ? null : onImage(point(event)) });
  }

  const focus = state.pin ?? (cursor && onImage(cursor));
  const layers = useMemo(() => [left, right].filter((layer) => layer !== null), [left, right]);

  return (
    <section className="compare" aria-label={t("COMPARE")} ref={root}>
      {shown ? (
        <VersionChoice
          options={options}
          shown={shown}
          onChoose={(side, id) => onChoose(choose(shown, side, id))}
          onWhole={setWhole}
        />
      ) : null}
      <div
        ref={area}
        className="stage"
        data-movable={state.view !== null}
        data-loupe={state.loupe}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onPointerLeave={() => setCursor(null)}
      >
        <canvas ref={canvas} width={stage.width} height={stage.height} />
        {left && whole !== "right" ? <Label side="left" layer={left} /> : null}
        {right && whole !== "left" ? <Label side="right" layer={right} /> : null}
        {ready && right ? (
          <div
            ref={divider}
            className="divider"
            role="slider"
            tabIndex={0}
            aria-label={t("SPLIT")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round((atSplit / stage.width) * 100)}
            data-hidden={whole !== null}
            style={{ transform: `translateX(${atSplit / ratio}px)` }}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.stopPropagation();
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                change({ split: splitAt(stage, placement, point(event).x) });
              }
            }}
            onKeyDown={(event) => {
              const next = splitByKey(stage, placement, state.split, event.key, event.shiftKey);
              if (next === null) return;
              event.preventDefault();
              change({ split: next });
            }}
          >
            <span className="divider-grip">
              <ChevronsLeftRight size={16} />
            </span>
          </div>
        ) : null}
        {ready && state.loupe && focus ? (
          <Loupe
            scene={scene}
            placement={placement}
            layers={layers}
            focus={focus}
            settings={state}
            ratio={ratio}
          />
        ) : null}
      </div>
      <ViewControls
        state={state}
        zoom={zoom}
        stretches={layers.some(({ size }) => size.width < scene.frame.width)}
        onZoom={(next) => {
          const middle = { x: stage.width / 2, y: stage.height / 2 };
          change({ view: next === null ? null : zoomAt(scene, placement, middle, next) });
        }}
        onLoupe={toggleLoupe}
        onChange={change}
      />
    </section>
  );
}

const pointOf = (event: MouseEvent | PointerEvent, element: HTMLElement, ratio: number): Point => {
  const box = element.getBoundingClientRect();
  return { x: (event.clientX - box.left) * ratio, y: (event.clientY - box.top) * ratio };
};

/** Kuca li se tekst, bira nešto van poređenja ili je otvoren dijalog. */
function busy(event: KeyboardEvent, root: HTMLElement | null): boolean {
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest("textarea, input:not([type=range]), [role=dialog]")) return true;
  return target?.closest("select") != null && !root?.contains(target);
}

interface VersionLayer extends Layer {
  name: string;
  loading: boolean;
  progress: number | null;
  failed: boolean;
}

/** Slika jedne strane: sličica dok cela ne stigne. */
function useLayer(version: Version | null): VersionLayer | null {
  const full = usePixels(version?.url ?? null);
  const loading = version !== null && !full.pixels && !full.error;
  const thumb = usePixels(version && loading ? thumbUrl(version.url) : null);
  const pixels = full.pixels ?? thumb.pixels;
  const { progress } = full;
  const failed = full.error !== null;
  const { name, size: { width, height } = { width: 0, height: 0 } } = version ?? {};
  return useMemo(
    () =>
      name === undefined
        ? null
        : { name, size: { width, height }, pixels, loading, progress, failed },
    [name, width, height, pixels, loading, progress, failed],
  );
}

function Label({ side, layer }: { side: Side; layer: VersionLayer }) {
  const { t } = useText();
  const { name, loading, progress, failed } = layer;
  return (
    <div className="compare-label" data-side={side} title={name}>
      <span>{name}</span>
      {loading ? (
        <span className="compare-loading" role="status">
          <Spinner />
          {progress === null
            ? t("LOADING_IMAGE")
            : t("LOADING_PART", { percent: Math.round(progress * 100) })}
        </span>
      ) : null}
      {failed ? <span role="alert">{t("IMAGE_FAILED")}</span> : null}
    </div>
  );
}
