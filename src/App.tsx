import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { motion } from "framer-motion";
import { Grip } from "lucide-react";
import {
  availableMonitors,
  getCurrentWindow,
  type Monitor,
} from "@tauri-apps/api/window";
import { emit, listen } from "@tauri-apps/api/event";
import {
  command,
  loadWallpaper,
  native,
  patchWidget,
  reportError,
  useEngine,
  type Wallpaper,
} from "./engine";
import { ContextMenu, Mark } from "./components";
import { forwardClick, WidgetFace } from "./widgets";
import { useDesktopGesture } from "./gestures";
import type { Edge } from "./geometry";
import { shortcutFromEvent } from "./model";
import { Hub } from "./Hub";
const params = new URLSearchParams(location.search);
export function App() {
  if (params.get("view") === "splash") return <Splash />;
  const id = params.get("widget");
  return id ? <Overlay id={id} /> : <Hub />;
}
function Splash() {
  return (
    <div className="splash">
      <motion.div
        className="splash-content"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.65 }}
      >
        <Mark size={54} />
        <h1>
          still<span>.</span>
        </h1>
        <div className="splash-progress">
          <motion.span
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 1.6, ease: "easeInOut" }}
          />
        </div>
        <span className="splash-version">{__APP_VERSION__}</span>
      </motion.div>
    </div>
  );
}
const directions = [
  "North",
  "NorthEast",
  "East",
  "SouthEast",
  "South",
  "SouthWest",
  "West",
  "NorthWest",
] as const;

type Placement = {
  wallpaper: Wallpaper;
  monitors: Monitor[];
  x: number;
  y: number;
  scale: number;
};
/** Positions the wallpaper exactly as Windows draws it behind this window. */
function wallpaperBackground(p: Placement): CSSProperties {
  const { wallpaper: wp, monitors, scale } = p;
  if (!wp.available || !monitors.length) return { backgroundColor: wp.color };
  const monitor =
    monitors.find(
      (m) =>
        p.x + 8 >= m.position.x &&
        p.x + 8 < m.position.x + m.size.width &&
        p.y + 8 >= m.position.y &&
        p.y + 8 < m.position.y + m.size.height,
    ) ?? monitors[0];
  let area = {
    x: monitor.position.x,
    y: monitor.position.y,
    w: monitor.size.width,
    h: monitor.size.height,
  };
  if (wp.style === "span") {
    const left = Math.min(...monitors.map((m) => m.position.x));
    const top = Math.min(...monitors.map((m) => m.position.y));
    const right = Math.max(...monitors.map((m) => m.position.x + m.size.width));
    const bottom = Math.max(...monitors.map((m) => m.position.y + m.size.height));
    area = { x: left, y: top, w: right - left, h: bottom - top };
  }
  const cover = Math.max(area.w / wp.width, area.h / wp.height);
  const contain = Math.min(area.w / wp.width, area.h / wp.height);
  const size =
    wp.style === "stretch"
      ? { w: area.w, h: area.h }
      : wp.style === "center" || wp.style === "tile"
        ? { w: wp.width, h: wp.height }
        : wp.style === "fit"
          ? { w: wp.width * contain, h: wp.height * contain }
          : { w: wp.width * cover, h: wp.height * cover };
  const origin =
    wp.style === "tile"
      ? { x: area.x, y: area.y }
      : { x: area.x + (area.w - size.w) / 2, y: area.y + (area.h - size.h) / 2 };
  return {
    backgroundColor: wp.color,
    backgroundImage: `url(${wp.url})`,
    backgroundRepeat: wp.style === "tile" ? "repeat" : "no-repeat",
    backgroundSize: `${size.w / scale}px ${size.h / scale}px`,
    backgroundPosition: `${(origin.x - p.x) / scale}px ${(origin.y - p.y) / scale}px`,
  };
}
function useWallpaperBackdrop(active: boolean) {
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    if (!active || !native) {
      setPlacement(null);
      return;
    }
    let disposed = false;
    const win = getCurrentWindow();
    let current: Placement | null = null;
    const set = (next: Partial<Placement>) => {
      if (!current || disposed) return;
      current = { ...current, ...next };
      setPlacement(current);
    };
    Promise.all([
      loadWallpaper(generation > 0),
      availableMonitors(),
      win.outerPosition(),
      win.scaleFactor(),
    ])
      .then(([wallpaper, monitors, position, scale]) => {
        current = { wallpaper, monitors, x: position.x, y: position.y, scale };
        if (!disposed) setPlacement(current);
      })
      .catch(reportError);
    const subscriptions = [
      win.onMoved(({ payload }) => set({ x: payload.x, y: payload.y })),
      win.onScaleChanged(({ payload }) => {
        void availableMonitors().then((monitors) =>
          set({ monitors, scale: payload.scaleFactor }),
        );
      }),
      listen("wallpaper-changed", () => setGeneration((n) => n + 1)),
    ];
    return () => {
      disposed = true;
      subscriptions.forEach((s) => void s.then((off) => off()));
    };
  }, [active, generation]);
  return placement ? wallpaperBackground(placement) : undefined;
}

function Overlay({ id }: { id: string }) {
  const { config, metrics, error } = useEngine();
  const widget = config.widgets[id];
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setMenu(null), []);
  // Edges that line up while this widget is dragged, and edges another
  // widget being dragged lines up with.
  const [guides, setGuides] = useState<Edge[]>([]);
  const [remote, setRemote] = useState<Edge[]>([]);
  const sent = useRef("[]");
  const gesture = useDesktopGesture((result) => {
    setGuides(result?.edges ?? []);
    const targets = result?.targets ?? [];
    const payload = JSON.stringify(targets);
    if (payload === sent.current) return;
    sent.current = payload;
    void emit("snap-guides", { from: id, targets });
  });
  useEffect(() => {
    const off = listen<{ from: string; targets: { id: string; edge: Edge }[] }>(
      "snap-guides",
      (e) => {
        if (e.payload.from === id) return;
        setRemote(e.payload.targets.filter((t) => t.id === id).map((t) => t.edge));
      },
    );
    return () => void off.then((fn) => fn());
  }, [id]);
  const backdrop = useWallpaperBackdrop(
    !!widget?.enabled &&
      widget.appearance.blurMode === "wallpaper" &&
      widget.appearance.blur > 0,
  );
  useEffect(() => {
    document.documentElement.classList.add("overlay-document");
    return () => document.documentElement.classList.remove("overlay-document");
  }, []);
  if (!widget) return null;
  return (
    <div
      className={`overlay ${widget.locked ? "locked" : ""}`}
      style={backdrop}
      tabIndex={0}
      aria-label={`${widget.name}. ${widget.locked ? "Locked" : "Drag to move"}. Right-click for options.`}
      onPointerDown={(e) => {
        if (!menu && !widget.locked) gesture.begin(e);
      }}
      onPointerMove={gesture.move}
      onPointerUp={(e) => {
        if (gesture.end(e)) forwardClick(e.currentTarget, e.clientX, e.clientY);
      }}
      onPointerCancel={gesture.end}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({
          x: Math.max(4, Math.min(e.clientX, innerWidth - 232)),
          y: Math.max(4, Math.min(e.clientY, innerHeight - 202)),
        });
      }}
      onKeyDown={(e) => {
        if (
          e.key === "ContextMenu" ||
          shortcutFromEvent(e) === config.settings.shortcuts.widgetMenu
        ) {
          e.preventDefault();
          setMenu({ x: 8, y: 8 });
        }
      }}
    >
      <WidgetFace widget={widget} metrics={metrics} desktop />
      {[...new Set([...guides, ...remote])].map((edge) => (
        <div key={edge} className={`snap-guide ${edge}`} />
      ))}
      {!widget.locked && (
        <div className="widget-drag-hint">
          <Grip size={13} />
        </div>
      )}
      {!menu &&
        !widget.locked &&
        directions.map((d) => (
          <div
            key={d}
            className={`resize-handle resize-${d}`}
            onPointerDown={(e) => gesture.begin(e, d)}
          />
        ))}
      {menu && (
        <ContextMenu
          {...menu}
          widget={widget}
          patch={(p) => void patchWidget(id, p)}
          edit={() => void command("open_editor", { id })}
          close={close}
        />
      )}
      {error && <div className="overlay-error">{error}</div>}
    </div>
  );
}
