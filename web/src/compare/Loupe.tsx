import { useLayoutEffect, useRef } from "react";
import { useText } from "../text/index.ts";
import {
  besideLens,
  type Placement,
  type Point,
  pixelOf,
  placeInLens,
  type Scene,
  toStage,
  zoomOf,
} from "./geometry.ts";
import { type Layer, paint } from "./paint.ts";
import type { CompareState } from "./state.ts";

/** Razmak lupe od tačke koju pokazuje i visina reda sa koordinatama, u CSS pikselima. */
const GAP = 20;
const CAPTION = 24;
const SEAM = 2;

interface Props {
  scene: Scene;
  placement: Placement;
  /** Jedna ili dve slike; svaka dobija svoje sočivo. */
  layers: (Layer & { name: string })[];
  /** Tačka originala u sredini sočiva. */
  focus: Point;
  settings: Pick<CompareState, "magnify" | "lens" | "stretch" | "pin">;
  ratio: number;
}

/**
 * Isto mesto iz obe slike, jedno pored drugog. Sočivo podeljeno po sredini bi svaki detalj
 * pokazalo samo iz jedne verzije, a ovde se isti piksel vidi u obe.
 */
export function Loupe({ scene, placement, layers, focus, settings, ratio }: Props) {
  const { t } = useText();
  const canvas = useRef<HTMLCanvasElement>(null);
  const { stage, original, frame } = scene;
  const { magnify, stretch, pin } = settings;

  const count = layers.length;
  const room = Math.min(stage.height / ratio - CAPTION, (stage.width / ratio - SEAM) / count);
  const side = Math.max(1, Math.round(Math.min(settings.lens, room) * ratio));
  const seam = Math.round(SEAM * ratio);
  const width = side * count + seam * (count - 1);
  const anchor = toStage(placement, focus, original);
  const box = { width, height: side + CAPTION * ratio };
  const corner = besideLens(anchor, box, stage, GAP * ratio);

  useLayoutEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const lens = { width: side, height: side };
    const inLens = placeInLens(scene, placement, focus, magnify, lens);
    // Okvir tačno oko jednog piksela originala; na obe strane je na istom mestu.
    const pixel = { x: Math.floor(focus.x), y: Math.floor(focus.y) };
    const at = toStage(inLens, pixel, original);
    const cell = inLens.width / original.width;
    context.clearRect(0, 0, width, side);
    layers.forEach((layer, index) => {
      const from = index * (side + seam);
      const shifted = { ...inLens, left: inLens.left + from };
      paint(context, layer, shifted, { from, to: from + side }, frame, stretch);
      if (cell < 4) return;
      context.lineWidth = Math.max(1, Math.round(ratio));
      context.strokeStyle = "#fff";
      context.strokeRect(from + at.x, at.y, cell, cell);
      context.strokeStyle = "#000";
      const out = context.lineWidth;
      context.strokeRect(from + at.x - out, at.y - out, cell + 2 * out, cell + 2 * out);
    });
  }, [
    scene,
    placement,
    layers,
    focus,
    magnify,
    stretch,
    side,
    seam,
    width,
    ratio,
    original,
    frame,
  ]);

  const pixel = pixelOf(focus, original);
  return (
    <>
      {pin ? (
        <span className="pin" style={{ left: anchor.x / ratio, top: anchor.y / ratio }} />
      ) : null}
      <div
        className="loupe"
        data-pinned={pin !== null}
        style={{
          width: width / ratio,
          transform: `translate(${corner.x / ratio}px, ${corner.y / ratio}px)`,
        }}
      >
        <canvas
          ref={canvas}
          width={width}
          height={side}
          style={{ width: width / ratio, height: side / ratio }}
        />
        <p style={{ height: CAPTION }}>
          {pixel ? <span>{t("LOUPE_AT", pixel as { x: number; y: number })}</span> : null}
          <span>{Math.round(zoomOf(scene, placement) * magnify * 100)}%</span>
        </p>
      </div>
    </>
  );
}
