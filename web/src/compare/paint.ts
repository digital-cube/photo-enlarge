import type { Placement, Size } from "./geometry.ts";
import type { Pixels } from "./pixels.ts";
import type { Stretch } from "./state.ts";

export interface Layer {
  pixels: Pixels | null;
  /** Prava veličina slike; `pixels` je dotle možda samo sličica. */
  size: Size;
}

/** Crta sliku samo u uspravnoj traci od `from` do `to`; `placement` je položaj cele slike. */
export function paint(
  context: CanvasRenderingContext2D,
  { pixels, size }: Layer,
  placement: Placement,
  { from, to }: { from: number; to: number },
  frame: Size,
  stretch: Stretch,
) {
  if (!pixels || to <= from) return;
  const { left, top, width, height } = placement;
  context.save();
  context.beginPath();
  context.rect(from, 0, to - from, context.canvas.height);
  context.clip();
  const image = levelFor(pixels, width);
  if (pixels.width < size.width) {
    const inner = thumbContent(pixels, size);
    context.drawImage(
      image,
      inner.left,
      inner.top,
      inner.width,
      inner.height,
      left,
      top,
      width,
      height,
    );
  } else {
    context.imageSmoothingEnabled = isSmooth(width / size.width, size.width < frame.width, stretch);
    context.drawImage(image, left, top, width, height);
  }
  context.restore();
}

/**
 * Slika u punoj veličini okvira od 200 % naviše pokazuje svoje prave piksele. Ispod toga bi
 * pikseli bili nejednako široki, pa se ublažava (na 100 % to ništa ne menja). Slika koja se
 * razvlači na okvir prati izbor korisnika.
 */
export function isSmooth(screenPerPixel: number, stretched: boolean, stretch: Stretch): boolean {
  if (screenPerPixel < 1) return true;
  return stretched ? stretch === "smooth" : screenPerPixel < 2;
}

/** Sličica iz vola je kvadrat dopunjen providnim ivicama; ovo je deo u kome je slika. */
export function thumbContent(thumb: Size, image: Size): Placement {
  const scale = Math.min(thumb.width / image.width, thumb.height / image.height);
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  return {
    left: Math.floor((thumb.width - width) / 2),
    top: Math.floor((thumb.height - height) / 2),
    width,
    height,
  };
}

/** Najmanji nivo koji i dalje ima bar onoliko piksela koliko se crta. */
function levelFor({ levels }: Pixels, width: number): ImageBitmap {
  let chosen = levels[0] as ImageBitmap;
  for (const level of levels) if (level.width >= width) chosen = level;
  return chosen;
}
