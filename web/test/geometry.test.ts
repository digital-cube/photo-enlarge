import { describe, expect, test } from "vitest";
import {
  besideLens,
  fitZoom,
  frameOf,
  type MaybeView,
  moveBy,
  type Point,
  pixelOf,
  place,
  placeInLens,
  type Scene,
  splitAt,
  splitByKey,
  splitX,
  toImage,
  toStage,
  zoomAt,
  zoomOf,
} from "../src/compare/geometry.ts";
import { isSmooth, thumbContent } from "../src/compare/paint.ts";

const original = { width: 1124, height: 1396 };
const stage = { width: 1000, height: 600 };
const middle = { x: 500, y: 300 };
const enlarged = (factor: number) => ({
  width: Math.round(original.width * factor),
  height: Math.round(original.height * factor),
});
const sceneOf = (factor: number): Scene => ({ stage, original, frame: enlarged(factor) });
const zoomed = (scene: Scene, zoom: number, at: Point = middle): MaybeView =>
  zoomAt(scene, place(scene, null), at, zoom);

describe("ekran → original i rezultat", () => {
  for (const factor of [1, 1.5, 2, 4, 7.31]) {
    for (const zoom of [1, 2, 4]) {
      test(`uvećanje ${factor}×, zum ${zoom * 100}%`, () => {
        const scene = sceneOf(factor);
        const { frame } = scene;
        const placement = place(scene, zoomed(scene, zoom));
        expect(zoomOf(scene, placement)).toBe(zoom);
        // Svaki piksel rezultata zauzima tačno `zoom` piksela ekrana.
        const first = { x: Math.ceil(-placement.left / zoom), y: Math.ceil(-placement.top / zoom) };
        const corner = toStage(placement, first, frame);
        expect(Number.isInteger(corner.x)).toBe(true);
        for (const step of [0, 1, 30]) {
          const x = first.x + step;
          const y = first.y + step;
          const start = { x: corner.x + step * zoom, y: corner.y + step * zoom };
          const end = { x: start.x + zoom - 1, y: start.y + zoom - 1 };
          expect(pixelOf(toImage(placement, start, frame), frame)).toEqual({ x, y });
          expect(pixelOf(toImage(placement, end, frame), frame)).toEqual({ x, y });
          // Isti delić slike na originalu.
          expect(toImage(placement, start, original).x / original.width).toBeCloseTo(
            x / frame.width,
            10,
          );
        }
      });
    }
  }

  test("uklopljena slika: uglovi i tačka van slike", () => {
    const scene = sceneOf(4);
    const placement = place(scene, null);
    expect(zoomOf(scene, placement)).toBeCloseTo(600 / 5584);
    expect(placement.top).toBe(0);
    const at = (x: number, y: number) => pixelOf(toImage(placement, { x, y }, original), original);
    expect(at(placement.left, 0)).toEqual({ x: 0, y: 0 });
    expect(at(placement.left + placement.width - 0.01, 599.9)).toEqual({ x: 1123, y: 1395 });
    expect(at(placement.left - 1, 0)).toBeNull();
    expect(at(placement.left + placement.width + 1, 0)).toBeNull();
  });

  test("na ekran i nazad", () => {
    const scene = sceneOf(4);
    const placement = place(scene, zoomed(scene, 2.37, { x: 420, y: 80 }));
    const back = toImage(
      placement,
      toStage(placement, { x: 640.25, y: 310.5 }, original),
      original,
    );
    expect(back.x).toBeCloseTo(640.25);
    expect(back.y).toBeCloseTo(310.5);
  });
});

describe("zum i pomeranje", () => {
  const scene = sceneOf(4);

  test("ono što je pod kursorom ostaje pod njim", () => {
    const point = { x: 430, y: 210 };
    let view = zoomed(scene, 0.5, point);
    const under = toImage(place(scene, view), point, original);
    for (const zoom of [0.8, 1, 3.3, 4]) {
      const placement = place(scene, view);
      view = zoomAt(scene, placement, point, zoom);
      const now = toImage(place(scene, view), point, original);
      expect(Math.abs(now.x - under.x)).toBeLessThan(1);
      expect(Math.abs(now.y - under.y)).toBeLessThan(1);
    }
  });

  test("umanjivanje završava uklopljenom slikom, a uvećanje ima granicu", () => {
    expect(zoomed(scene, fitZoom(scene) * 0.5)).toBeNull();
    expect(zoomOf(scene, place(scene, zoomed(scene, 1000)))).toBe(16);
  });

  test("mala slika se ne uvećava da bi se uklopila", () => {
    const small = {
      stage,
      original: { width: 200, height: 100 },
      frame: { width: 200, height: 100 },
    };
    expect(place(small, null)).toEqual({ left: 400, top: 250, width: 200, height: 100 });
  });

  test("slika prati prevlačenje i staje na svojoj ivici", () => {
    const start = place(scene, zoomed(scene, 1));
    const moved = place(scene, moveBy(scene, start, 37, -12));
    expect([moved.left - start.left, moved.top - start.top]).toEqual([37, -12]);
    const end = place(scene, moveBy(scene, start, 1e6, -1e6));
    expect(end.left).toBe(0);
    expect(end.top).toBe(stage.height - end.height);
    expect(moveBy(scene, place(scene, null), 50, 50)).toBeNull();
  });

  test("pogled ostaje na istom mestu kad druga obrada ima drugo uvećanje", () => {
    const view = zoomed(scene, 1);
    const other = sceneOf(2);
    expect(place(other, view).left).toBe(place(scene, view).left);
    expect(zoomOf(other, place(other, view))).toBe(2);
  });

  test("okvir je veća slika", () => {
    expect(frameOf(original, enlarged(2), enlarged(4))).toEqual(enlarged(4));
    expect(frameOf(original)).toEqual(original);
  });
});

describe("lupa", () => {
  test("tačka koja se gleda je u sredini sočiva, uvećana u odnosu na prikaz", () => {
    const scene = sceneOf(4);
    const placement = place(scene, zoomed(scene, 1));
    const lens = { width: 220, height: 220 };
    const focus = { x: 512.5, y: 340.5 };
    const inLens = placeInLens(scene, placement, focus, 8, lens);
    expect(inLens.width).toBe(placement.width * 8);
    const center = toImage(inLens, { x: 110, y: 110 }, original);
    expect(pixelOf(center, original)).toEqual({ x: 512, y: 340 });
  });

  test("stoji pored tačke i ne izlazi iz prikaza", () => {
    const lens = { width: 442, height: 244 };
    expect(besideLens({ x: 100, y: 100 }, lens, stage, 20)).toEqual({ x: 120, y: 120 });
    expect(besideLens({ x: 900, y: 550 }, lens, stage, 20)).toEqual({ x: 438, y: 286 });
    expect(besideLens({ x: -500, y: 3000 }, lens, stage, 20)).toEqual({ x: 0, y: 356 });
  });
});

describe("klizač", () => {
  const scene = sceneOf(4);
  const fit = place(scene, null); // slika od 258. do 742. piksela
  const close = place(scene, zoomed(scene, 1));

  test("stoji samo preko vidljivog dela slike", () => {
    expect(splitX(stage, fit, 0.5)).toBe(500);
    expect(splitX(stage, fit, 0)).toBe(fit.left);
    expect(splitX(stage, fit, 1)).toBe(Math.round(fit.left + fit.width));
    expect(splitX(stage, close, 0)).toBe(0);
    expect(splitX(stage, close, 1)).toBe(1000);
  });

  test("prati pokazivač i van prikaza ostaje na ivici", () => {
    expect(splitAt(stage, close, 333)).toBe(0.333);
    expect(splitAt(stage, close, -80)).toBe(0);
    expect(splitAt(stage, close, 5000)).toBe(1);
  });

  test("tasteri", () => {
    const press = (key: string, big = false, split = 0.5) =>
      splitByKey(stage, close, split, key, big);
    expect(press("ArrowRight")).toBe(0.51);
    expect(press("ArrowLeft", true)).toBe(0.4);
    expect(press("Home")).toBe(0);
    expect(press("End")).toBe(1);
    expect(press("Enter")).toBeNull();
    // Od ivice slike kreće odmah, bez praznog hoda kroz deo gde slike nema.
    expect(splitByKey(stage, fit, 0, "ArrowRight", false)).toBe((fit.left + 10) / 1000);
  });
});

test("ublažavanje: rezultat pokazuje prave piksele od 200%, original po izboru", () => {
  expect(isSmooth(1, false, "pixels")).toBe(true);
  expect(isSmooth(2, false, "smooth")).toBe(false);
  expect(isSmooth(4, true, "smooth")).toBe(true);
  expect(isSmooth(4, true, "pixels")).toBe(false);
  expect(isSmooth(0.5, true, "pixels")).toBe(true);
});

test("sličica: samo slika, bez providnih ivica do kvadrata", () => {
  const square = { width: 512, height: 512 };
  expect(thumbContent(square, enlarged(4))).toEqual({ left: 50, top: 0, width: 412, height: 512 });
  expect(thumbContent(square, { width: 4000, height: 1000 })).toEqual({
    left: 0,
    top: 192,
    width: 512,
    height: 128,
  });
});
