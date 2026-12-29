import { type RefObject, useLayoutEffect, useState } from "react";
import type { Size } from "./geometry.ts";

/** Veličina elementa u fizičkim pikselima, i koliko ih je u jednom CSS pikselu. */
export function useStage(ref: RefObject<HTMLElement | null>): { stage: Size; ratio: number } {
  const [measured, setMeasured] = useState({ stage: { width: 0, height: 0 }, ratio: 1 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      const exact = entry.devicePixelContentBoxSize?.[0];
      const stage = exact
        ? { width: exact.inlineSize, height: exact.blockSize }
        : {
            width: Math.round(width * devicePixelRatio),
            height: Math.round(height * devicePixelRatio),
          };
      setMeasured({ stage, ratio: width > 0 ? stage.width / width : 1 });
    });
    try {
      observer.observe(element, { box: "device-pixel-content-box" });
    } catch {
      observer.observe(element); // Safari ne ume da izmeri fizičke piksele
    }
    return () => observer.disconnect();
  }, [ref]);
  return measured;
}
