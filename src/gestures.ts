import { useRef, type PointerEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LogicalPosition, LogicalSize } from "@tauri-apps/api/dpi";
import { native, reportError } from "./engine";
import { gestureBounds, type Bounds } from "./geometry";

type Origin = Bounds;
type Gesture = {
  pointer: number;
  startX: number;
  startY: number;
  dx: number;
  dy: number;
  edge: string;
  origin: Promise<Origin>;
  busy: boolean;
  frame: number;
  revision: number;
  ended: boolean;
};

// Screen coordinates remain stable while the window moves beneath the pointer.
// A single in-flight update plus rAF coalescing prevents IPC queues on fast mice.
export function useDesktopGesture() {
  const current = useRef<Gesture | null>(null);
  async function flush(g: Gesture) {
    if (g.busy) return;
    g.busy = true;
    const revision = g.revision;
    const dx = g.dx,
      dy = g.dy;
    try {
      const o = await g.origin;
      const { x, y, width, height } = gestureBounds(o, dx, dy, g.edge);
      const window = getCurrentWindow();
      if (g.edge) await window.setSize(new LogicalSize(width, height));
      await window.setPosition(new LogicalPosition(x, y));
    } catch (e) {
      reportError(e);
      g.ended = true;
    } finally {
      g.busy = false;
      if (revision !== g.revision) schedule(g);
      else if (g.ended && current.current === g) current.current = null;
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
    ]).then(([p, s, scale]) => ({
      ...p.toLogical(scale),
      ...s.toLogical(scale),
    }));
    current.current = {
      pointer: e.pointerId,
      startX: e.screenX,
      startY: e.screenY,
      dx: 0,
      dy: 0,
      edge,
      origin,
      busy: false,
      frame: 0,
      revision: 0,
      ended: false,
    };
  }
  function move(e: PointerEvent<HTMLElement>) {
    const g = current.current;
    if (!g || g.pointer !== e.pointerId || g.ended) return;
    g.dx = e.screenX - g.startX;
    g.dy = e.screenY - g.startY;
    g.revision++;
    schedule(g);
  }
  function end(e: PointerEvent<HTMLElement>) {
    const g = current.current;
    if (!g || g.pointer !== e.pointerId) return;
    move(e);
    g.ended = true;
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
    schedule(g);
  }
  return { begin, move, end };
}
