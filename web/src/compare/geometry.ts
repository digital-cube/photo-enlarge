/**
 * Preračunavanje između ekrana, originala i rezultata.
 *
 * Sve na ekranu je u fizičkim pikselima, da 100 % znači tačno jedan piksel rezultata na jedan
 * piksel ekrana. „Okvir” su dimenzije veće od dve slike koje se porede: druga se razvlači na
 * njih, pa ista tačka ekrana uvek pokazuje isto mesto na obe.
 */

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/**
 * Piksel originala u sredini prikaza i broj piksela ekrana po pikselu originala. Ne zavisi od
 * toga šta se poredi, pa pogled ostaje na istom mestu i kad se izabere druga obrada.
 */
export interface View extends Point {
  scale: number;
}

/** `null` umesto pogleda: slika je uklopljena u prikaz. */
export type MaybeView = View | null;

export interface Scene {
  /** Prostor na ekranu u kome se slika gleda. */
  stage: Size;
  original: Size;
  frame: Size;
}

/** Gde na prikazu leži cela slika; deo može da bude van njega. */
export interface Placement extends Size {
  left: number;
  top: number;
}

/** Piksela ekrana po pikselu okvira. */
export const MAX_ZOOM = 16;

export const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

/** Veća od slika koje se porede. */
export const frameOf = (first: Size, ...rest: Size[]): Size =>
  rest.reduce((frame, size) => (size.width > frame.width ? size : frame), first);

/** Uvećanje pri kome cela slika staje u prikaz; mala slika se ne uvećava. */
export const fitZoom = ({ stage, frame }: Scene) =>
  Math.min(1, stage.width / frame.width, stage.height / frame.height);

export function place(scene: Scene, view: MaybeView): Placement {
  const { stage, original, frame } = scene;
  const fit = fitZoom(scene);
  const zoom = view
    ? clamp(wholePercent((view.scale * original.width) / frame.width), fit, MAX_ZOOM)
    : fit;
  const width = frame.width * zoom;
  const height = frame.height * zoom;
  return {
    left: edge(view ? view.x / original.width : 0.5, width, stage.width),
    top: edge(view ? view.y / original.height : 0.5, height, stage.height),
    width,
    height,
  };
}

/** Slika manja od prikaza stoji u sredini, a veća ne može da se odvuče dalje od svoje ivice. */
const edge = (center: number, size: number, stage: number) =>
  Math.round(
    size <= stage ? (stage - size) / 2 : clamp(stage / 2 - center * size, stage - size, 0),
  );

/** Uklanja grešku zaokruživanja, inače bi 100 % iz adrese bilo 99,9999 % i slika mutna. */
function wholePercent(zoom: number): number {
  const whole = Math.round(zoom * 100) / 100;
  return Math.abs(zoom - whole) < 1e-5 ? whole : zoom;
}

export const zoomOf = ({ frame }: Scene, placement: Placement) => placement.width / frame.width;

function viewOf({ stage, original }: Scene, placement: Placement): View {
  return {
    x: ((stage.width / 2 - placement.left) / placement.width) * original.width,
    y: ((stage.height / 2 - placement.top) / placement.height) * original.height,
    scale: placement.width / original.width,
  };
}

/** Novo uvećanje oko tačke: ono što je pod njom ostaje pod njom. */
export function zoomAt(
  scene: Scene,
  placement: Placement,
  point: Point,
  requested: number,
): MaybeView {
  const zoom = Math.min(requested, MAX_ZOOM);
  if (zoom <= fitZoom(scene)) return null;
  const ratio = zoom / zoomOf(scene, placement);
  return settled(scene, {
    left: point.x - (point.x - placement.left) * ratio,
    top: point.y - (point.y - placement.top) * ratio,
    width: scene.frame.width * zoom,
    height: scene.frame.height * zoom,
  });
}

/** Pomeranje za (dx, dy) od zatečenog položaja. */
export function moveBy(scene: Scene, start: Placement, dx: number, dy: number): MaybeView {
  if (zoomOf(scene, start) <= fitZoom(scene)) return null;
  return settled(scene, { ...start, left: start.left + dx, top: start.top + dy });
}

/** Pogled bez dela koji bi izašao preko ivice, da sledeće pomeranje krene odmah. */
const settled = (scene: Scene, placement: Placement) =>
  viewOf(scene, place(scene, viewOf(scene, placement)));

/** Tačka ekrana → tačka na slici bilo koje veličine (originalu ili rezultatu); može i van nje. */
export const toImage = (placement: Placement, point: Point, image: Size): Point => ({
  x: ((point.x - placement.left) * image.width) / placement.width,
  y: ((point.y - placement.top) * image.height) / placement.height,
});

export const toStage = (placement: Placement, point: Point, image: Size): Point => ({
  x: placement.left + (point.x * placement.width) / image.width,
  y: placement.top + (point.y * placement.height) / image.height,
});

/** Piksel slike kome tačka pripada, ili `null` van slike. */
export function pixelOf({ x, y }: Point, image: Size): Point | null {
  const pixel = { x: Math.floor(x), y: Math.floor(y) };
  const inside = pixel.x >= 0 && pixel.y >= 0 && pixel.x < image.width && pixel.y < image.height;
  return inside ? pixel : null;
}

/** Položaj cele slike u sočivu, tako da `focus` (tačka originala) bude u njegovoj sredini. */
export function placeInLens(
  { original }: Scene,
  placement: Placement,
  focus: Point,
  magnify: number,
  lens: Size,
): Placement {
  const width = placement.width * magnify;
  const height = placement.height * magnify;
  return {
    left: Math.round(lens.width / 2 - (focus.x / original.width) * width),
    top: Math.round(lens.height / 2 - (focus.y / original.height) * height),
    width,
    height,
  };
}

/** Lupa stoji pored tačke koju pokazuje, sa one strane gde ima mesta. */
export function besideLens(anchor: Point, lens: Size, stage: Size, gap: number): Point {
  const side = (at: number, size: number, space: number) => {
    const after = at + gap;
    const start = after + size <= space ? after : at - gap - size;
    return clamp(start, 0, Math.max(0, space - size));
  };
  return {
    x: side(anchor.x, lens.width, stage.width),
    y: side(anchor.y, lens.height, stage.height),
  };
}

// Klizač. Čuva se kao deo širine prikaza (0–1), a stoji samo preko vidljivog dela slike.

export function splitX(stage: Size, placement: Placement, split: number): number {
  const from = Math.max(0, placement.left);
  const to = Math.min(stage.width, placement.left + placement.width);
  return Math.round(clamp(split * stage.width, from, to));
}

export const splitAt = (stage: Size, placement: Placement, x: number) =>
  splitX(stage, placement, x / stage.width) / stage.width;

/** Nov položaj klizača za pritisnut taster; `null` ako taster nije njegov. */
export function splitByKey(
  stage: Size,
  placement: Placement,
  split: number,
  key: string,
  big: boolean,
): number | null {
  const x = splitX(stage, placement, split);
  const step = Math.max(1, stage.width * (big ? 0.1 : 0.01));
  const next: Record<string, number> = {
    ArrowLeft: x - step,
    ArrowRight: x + step,
    Home: 0,
    End: stage.width,
  };
  const target = next[key];
  return target === undefined ? null : splitAt(stage, placement, target);
}
