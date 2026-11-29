import { limits } from "./model";
export type Bounds = { x: number; y: number; width: number; height: number };

/**
 * New bounds for a drag (no edge) or a resize from `edge`. `scale` turns the
 * size limits, which are in logical pixels, into the units of `origin`.
 */
export function gestureBounds(
  origin: Bounds,
  dx: number,
  dy: number,
  edge = "",
  scale = 1,
): Bounds {
  const w = (v: number) =>
    Math.max(limits.minWidth * scale, Math.min(limits.maxWidth * scale, v));
  const h = (v: number) =>
    Math.max(limits.minHeight * scale, Math.min(limits.maxHeight * scale, v));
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

export type Edge = "left" | "right" | "centerX" | "top" | "bottom" | "centerY";
export type SnapTarget = Bounds & { id: string };
export interface SnapResult {
  bounds: Bounds;
  /** Edges of the moving widget that line up with something. */
  edges: Edge[];
  /** Edges of other widgets they line up with, to highlight there too. */
  targets: { id: string; edge: Edge }[];
}

const at = (b: Bounds, edge: Edge) =>
  edge === "left"
    ? b.x
    : edge === "right"
      ? b.x + b.width
      : edge === "centerX"
        ? b.x + b.width / 2
        : edge === "top"
          ? b.y
          : edge === "bottom"
            ? b.y + b.height
            : b.y + b.height / 2;

const axes = {
  x: { start: "left", end: "right", center: "centerX", resize: { West: "left", East: "right" } },
  y: { start: "top", end: "bottom", center: "centerY", resize: { North: "top", South: "bottom" } },
} as const;

/**
 * Pulls a widget being dragged or resized onto nearby edges and centers of
 * other widgets and of the screens' work areas. Each axis snaps on its own,
 * to whatever is closest within `threshold`.
 */
export function snap(
  bounds: Bounds,
  edge: string,
  widgets: SnapTarget[],
  areas: Bounds[],
  threshold: number,
  scale = 1,
): SnapResult {
  const result = { ...bounds };
  for (const axis of ["x", "y"] as const) {
    const a = axes[axis];
    // Which of our edges may move: all three while dragging, one while resizing.
    const resizing = Object.entries(a.resize).find(([dir]) => edge.includes(dir));
    if (edge && !resizing) continue;
    const own: Edge[] = resizing ? [resizing[1]] : [a.start, a.end, a.center];
    let best: { delta: number; edge: Edge } | null = null;
    const consider = (mine: Edge, value: number) => {
      const delta = value - at(result, mine);
      if (Math.abs(delta) <= threshold && (!best || Math.abs(delta) < Math.abs(best.delta)))
        best = { delta, edge: mine };
    };
    for (const mine of own) {
      const sides = mine === a.center ? [a.center] : [a.start, a.end];
      for (const t of widgets) for (const theirs of sides) consider(mine, at(t, theirs));
      // Screen edges line up with the same side; centers with the center.
      for (const area of areas) consider(mine, at(area, mine));
    }
    if (!best) continue;
    const { delta, edge: moved } = best as { delta: number; edge: Edge };
    const pos = axis === "x" ? "x" : "y";
    const size = axis === "x" ? "width" : "height";
    if (!resizing) result[pos] += delta;
    else {
      const min = (axis === "x" ? limits.minWidth : limits.minHeight) * scale;
      const max = (axis === "x" ? limits.maxWidth : limits.maxHeight) * scale;
      const next = moved === a.end ? result[size] + delta : result[size] - delta;
      if (next < min || next > max) continue;
      if (moved === a.start) result[pos] += delta;
      result[size] = next;
    }
  }
  // Report everything that lines up now, so both widgets can show it.
  const edges = new Set<Edge>();
  const targets: SnapResult["targets"] = [];
  const close = (p: number, q: number) => Math.abs(p - q) < 0.5;
  for (const axis of ["x", "y"] as const) {
    const a = axes[axis];
    for (const mine of [a.start, a.end, a.center] as Edge[]) {
      const sides = mine === a.center ? [a.center] : [a.start, a.end];
      for (const t of widgets)
        for (const theirs of sides as Edge[])
          if (close(at(result, mine), at(t, theirs))) {
            edges.add(mine);
            targets.push({ id: t.id, edge: theirs });
          }
      if (areas.some((area) => close(at(result, mine), at(area, mine)))) edges.add(mine);
    }
  }
  return { bounds: result, edges: [...edges], targets };
}
