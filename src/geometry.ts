import { limits } from "./model";
export type Bounds = { x: number; y: number; width: number; height: number };
const w = (v: number) => Math.max(limits.minWidth, Math.min(limits.maxWidth, v));
const h = (v: number) => Math.max(limits.minHeight, Math.min(limits.maxHeight, v));
export function gestureBounds(
  origin: Bounds,
  dx: number,
  dy: number,
  edge = "",
): Bounds {
  let { x, y, width, height } = origin;
  if (!edge) {
    x += dx;
    y += dy;
  } else {
    if (edge.includes("East")) width = w(origin.width + dx);
    if (edge.includes("South")) height = h(origin.height + dy);
    if (edge.includes("West")) {
      width = w(origin.width - dx);
      x += origin.width - width;
    }
    if (edge.includes("North")) {
      height = h(origin.height - dy);
      y += origin.height - height;
    }
  }
  return { x, y, width, height };
}
