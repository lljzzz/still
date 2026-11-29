import { useRef, type PointerEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { PhysicalPosition, PhysicalSize } from "@tauri-apps/api/dpi";
import { native, reportError } from "./engine";
import { gestureBounds, snap, type Bounds, type SnapResult, type SnapTarget } from "./geometry";

/** Everything here is in physical pixels, so it works across screens with different scaling. */
type Origin = Bounds & { scale: number };
type Targets = { widgets: SnapTarget[]; areas: Bounds[] };
type Gesture = {
  pointer: number;
  startX: number;
  startY: number;
  dx: number;
  dy: number;
  edge: string;
  origin: Promise<Origin>;
  targets: Promise<Targets>;
  /** Alt turns snapping off for as long as it's held. */
  free: boolean;
  busy: boolean;
  frame: number;
  revision: number;
  ended: boolean;
  /** False until the pointer has moved far enough to count as a drag. */
  dragging: boolean;
};

/** How far the pointer moves, in px, before a press becomes a drag. */
const DRAG_SLOP = 4;
/** How close, in logical px, an edge has to come before it snaps. */
const SNAP_DISTANCE = 8;
const noTargets: Targets = { widgets: [], areas: [] };

// Screen coordinates remain stable while the window moves beneath the pointer.
// A single in-flight update plus rAF coalescing prevents IPC queues on fast mice.
export function useDesktopGesture(onSnap?: (result: SnapResult | null) => void) {
  const current = useRef<Gesture | null>(null);
  const snapRef = useRef(onSnap);
  snapRef.current = onSnap;
  async function flush(g: Gesture) {
    if (g.busy) return;
    g.busy = true;
    const revision = g.revision;
    const dx = g.dx,
      dy = g.dy;
    try {
      const o = await g.origin;
      let next = gestureBounds(o, dx * o.scale, dy * o.scale, g.edge, o.scale);
      if (g.free) snapRef.current?.(null);
      else {
        const t = await g.targets;
        const snapped = snap(next, g.edge, t.widgets, t.areas, SNAP_DISTANCE * o.scale, o.scale);
        next = snapped.bounds;
        snapRef.current?.(snapped);
      }
      const window = getCurrentWindow();
      const round = (v: number) => Math.round(v);
      if (g.edge) await window.setSize(new PhysicalSize(round(next.width), round(next.height)));
      await window.setPosition(new PhysicalPosition(round(next.x), round(next.y)));
    } catch (e) {
      reportError(e);
      g.ended = true;
    } finally {
      g.busy = false;
      if (revision !== g.revision) schedule(g);
      else if (g.ended && current.current === g) {
        current.current = null;
        snapRef.current?.(null);
      }
    }
  }
  function schedule(g: Gesture) {
    if (g.frame || g.busy) return;
    g.frame = requestAnimationFrame(() => {
      g.frame = 0;
      void flush(g);
    });
  }
  function begin(e: PointerEvent<HTMLElement>, edge = "") {
    if (!native || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const window = getCurrentWindow();
    const origin = Promise.all([
      window.outerPosition(),
      window.innerSize(),
      window.scaleFactor(),
    ]).then(([p, s, scale]) => ({ x: p.x, y: p.y, width: s.width, height: s.height, scale }));
    current.current = {
      pointer: e.pointerId,
      startX: e.screenX,
      startY: e.screenY,
      dx: 0,
      dy: 0,
      edge,
      origin,
      targets: invoke<Targets>("snap_targets").catch(() => noTargets),
      free: e.altKey,
      busy: false,
      frame: 0,
      revision: 0,
      ended: false,
      dragging: false,
    };
  }
  function move(e: PointerEvent<HTMLElement>) {
    const g = current.current;
    if (!g || g.pointer !== e.pointerId || g.ended) return;
    g.dx = e.screenX - g.startX;
    g.dy = e.screenY - g.startY;
    g.free = e.altKey;
    if (!g.dragging && Math.hypot(g.dx, g.dy) < DRAG_SLOP) return;
    g.dragging = true;
    g.revision++;
    schedule(g);
  }
  /** Ends the gesture. Returns true when it was a click rather than a drag. */
  function end(e: PointerEvent<HTMLElement>) {
    const g = current.current;
    if (!g || g.pointer !== e.pointerId) return false;
    // Finish where the last move left off. The window may have just snapped
    // away from under the pointer, so the release point would undo the snap.
    g.ended = true;
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
    if (!g.dragging) {
      current.current = null;
      return e.type === "pointerup" && !g.edge;
    }
    schedule(g);
    return false;
  }
  return { begin, move, end };
}
