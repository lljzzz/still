import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  clockParts,
  fieldValues,
  formatDate,
  pickDisk,
  readMetric,
  type MetricId,
  type MetricReading,
  type Metrics,
  type WidgetConfig,
} from "./model";
import {
  fontFaces,
  metricHistory,
  native,
  networkPeak,
  reportError,
  stageCode,
  subscribeAudio,
  subscribeMedia,
  controlMedia,
} from "./engine";
import { buildCodeDocument, CODE_ORIGIN } from "./code";

export interface CodeError {
  message: string;
  line: number | null;
}

const alpha = (opacity: number) =>
  Math.round(opacity * 255)
    .toString(16)
    .padStart(2, "0");

export function WidgetFace({
  widget,
  metrics,
  miniature = false,
  desktop = false,
  onCodeError,
}: {
  widget: WidgetConfig;
  metrics: Metrics | null;
  miniature?: boolean;
  /** Rendered in a desktop window, where acrylic is drawn by Windows. */
  desktop?: boolean;
  onCodeError?: (error: CodeError | null) => void;
}) {
  const [date, setDate] = useState(() => new Date());
  const reduced = useReducedMotion();
  const animate = widget.appearance.animations && !reduced && !miniature;
  const needsClock =
    widget.kind === "clock" ||
    widget.blocks.some((b) => b.type === "time" || b.type === "date");
  useEffect(() => {
    if (!needsClock) return;
    const timer = window.setInterval(() => setDate(new Date()), 1000);
    return () => clearInterval(timer);
  }, [needsClock]);
  const a = widget.appearance;
  const backdrop =
    a.blurMode === "wallpaper" && a.blur > 0
      ? `blur(${a.blur}px)`
      : a.blurMode === "acrylic" && !desktop
        ? "blur(26px) saturate(1.3)"
        : undefined;
  const style = {
    "--accent": a.accent,
    "--widget-scale": a.scale,
    "--pad": `${a.padding}px`,
    "--muted": a.mutedOpacity,
    "--text-justify":
      a.align === "left"
        ? "flex-start"
        : a.align === "right"
          ? "flex-end"
          : "center",
    fontFamily: `${a.font}, sans-serif`,
    borderRadius: a.radius,
    borderWidth: a.borderWidth,
    borderStyle: "solid",
    borderColor: a.borderWidth
      ? `${a.borderColor}${alpha(a.borderOpacity)}`
      : "transparent",
    color: a.textColor,
    textAlign: a.align,
    fontWeight: a.fontWeight,
    backgroundColor: `${a.background}${alpha(a.opacity)}`,
    backdropFilter: backdrop,
  } as CSSProperties;
  const parts = clockParts(date, widget.hour24, widget.leadingZero);
  return (
    <article
      className={[
        "widget-face",
        `${widget.kind}-face`,
        miniature && "miniature",
        a.textShadow && "text-shadow",
        !a.markers && "no-markers",
      ]
        .filter(Boolean)
        .join(" ")}
      style={style}
      aria-label={widget.name}
    >
      {widget.kind === "clock" ? (
        <div className="clock-content">
          {widget.showDay && (
            <div className="widget-eyebrow">
              <span className="accent-mark" />
              {date.toLocaleDateString("en", { weekday: "long" })}
            </div>
          )}
          <div className="clock-time">
            <span>{parts.time}</span>
            {widget.showSeconds && (
              <span className="clock-seconds">
                <motion.span
                  key={parts.seconds}
                  initial={animate ? { opacity: 0.35, y: 3 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16 }}
                >
                  {parts.seconds}
                </motion.span>
              </span>
            )}
            {!widget.hour24 && <small>{parts.period}</small>}
          </div>
          {widget.showDate && (
            <div className="clock-date">
              {formatDate(date, widget.dateFormat)}
            </div>
          )}
          {widget.showSeconds && widget.secondsBar && (
            <div className="seconds-track">
              <motion.div
                animate={{ width: `${((date.getSeconds() + 1) / 60) * 100}%` }}
                transition={{ duration: animate ? 0.65 : 0 }}
              />
            </div>
          )}
        </div>
      ) : widget.kind === "system" ? (
        <SystemContent widget={widget} metrics={metrics} animate={animate} />
      ) : widget.kind === "code" ? (
        <CodeFrame widget={widget} metrics={metrics} onError={onCodeError} />
      ) : (
        <div className="custom-widget-content">
          {widget.blocks.map((block, index) => (
            <div
              key={index}
              style={{
                fontSize: `min(${(block.size ?? 18) * a.scale}px, 12cqh)`,
              }}
            >
              {block.type === "text"
                ? block.text
                : block.type === "time"
                  ? parts.time
                  : block.type === "date"
                    ? formatDate(date, widget.dateFormat)
                    : blockReading(block.type, metrics, widget.disk)}
            </div>
          ))}
        </div>
      )}
    </article>
  );
}
/**
 * Runs a code widget in a sandboxed frame (scripts only: no same-origin
 * access, network, popups or navigation) and feeds it data by postMessage.
 */
/**
 * Sends a click at a point in `root` to the code widget under it. Desktop
 * widgets stay draggable, so their frames don't get the mouse directly.
 */
export function forwardClick(root: HTMLElement, clientX: number, clientY: number) {
  for (const frame of root.querySelectorAll<HTMLIFrameElement>("iframe.code-frame")) {
    const r = frame.getBoundingClientRect();
    if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) continue;
    const scale = r.width / (frame.offsetWidth || r.width);
    frame.contentWindow?.postMessage(
      { still: 1, type: "click", data: { x: (clientX - r.left) / scale, y: (clientY - r.top) / scale } },
      "*",
    );
  }
}
const mediaActions = ["toggle", "play", "pause", "next", "previous", "seek"];

function CodeFrame({
  widget,
  metrics,
  onError,
}: {
  widget: WidgetConfig;
  metrics: Metrics | null;
  onError?: (error: CodeError | null) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const { html, css, js, permissions } = widget.code;
  const doc = useMemo(() => buildCodeDocument({ html, css, js }), [html, css, js]);
  const [src, setSrc] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const errorRef = useRef(onError);
  errorRef.current = onError;
  const a = widget.appearance;
  const theme = useMemo(
    () => ({
      accent: a.accent,
      text: a.textColor,
      background: a.background,
      muted: a.mutedOpacity,
      font: a.font,
      weight: a.fontWeight,
      scale: a.scale,
    }),
    [a.accent, a.textColor, a.background, a.mutedOpacity, a.font, a.fontWeight, a.scale],
  );
  const valuesKey = JSON.stringify(fieldValues(widget));
  const values = useMemo(() => JSON.parse(valuesKey), [valuesKey]);
  const audio = permissions.includes("audio");
  const usesMetrics = permissions.includes("metrics");
  const usesMedia = permissions.includes("media");
  const usesPlayback = permissions.includes("playback");
  const lastControl = useRef(0);
  // The widget's own font plus any picked in its font settings.
  const familiesKey = JSON.stringify([
    ...new Set([
      a.font,
      ...widget.code.fields
        .filter((f) => f.type === "font")
        .map((f) => String(values[f.key] ?? f.default)),
    ]),
  ]);
  const latest = useRef({ theme, values, metrics, usesPlayback });
  latest.current = { theme, values, metrics, usesPlayback };
  const post = useCallback(
    (type: string, data: unknown, transfer: Transferable[] = []) =>
      frame.current?.contentWindow?.postMessage({ still: 1, type, data }, "*", transfer),
    [],
  );
  useEffect(() => {
    setReady(false);
    errorRef.current?.(null);
    if (!native) return;
    let live = true;
    stageCode(doc)
      .then((token) => live && setSrc(`${CODE_ORIGIN}/${token}`))
      .catch(reportError);
    return () => {
      live = false;
    };
  }, [doc]);
  useEffect(() => {
    const receive = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      if (e.data?.still !== 1) return;
      if (e.data.type === "ready") {
        const { theme, values, metrics } = latest.current;
        post("init", {
          theme,
          values,
          metrics: usesMetrics ? metrics : null,
          audio: null,
          media: null,
        });
        setReady(true);
      } else if (e.data.type === "control") {
        const { action, position } = e.data;
        // A widget can't spam the player: one press every 150 ms at most.
        const now = performance.now();
        if (!latest.current.usesPlayback || !mediaActions.includes(action)) return;
        if (now - lastControl.current < 150) return;
        lastControl.current = now;
        controlMedia(action, typeof position === "number" ? position : undefined).catch(reportError);
      } else if (e.data.type === "menu" && frame.current) {
        // Right-clicking inside the widget still opens Still's menu.
        const f = frame.current;
        const r = f.getBoundingClientRect();
        const scale = r.width / (f.offsetWidth || r.width);
        f.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: r.left + Number(e.data.x) * scale,
            clientY: r.top + Number(e.data.y) * scale,
          }),
        );
      } else if (e.data.type === "error") {
        errorRef.current?.({
          message: String(e.data.message).slice(0, 300),
          line: typeof e.data.line === "number" && e.data.line > 0 ? e.data.line : null,
        });
      }
    };
    addEventListener("message", receive);
    return () => removeEventListener("message", receive);
  }, [post, usesMetrics]);
  useEffect(() => {
    if (ready) post("theme", theme);
  }, [ready, theme, post]);
  useEffect(() => {
    if (ready) post("values", values);
  }, [ready, values, post]);
  useEffect(() => {
    if (ready && usesMetrics && metrics) post("metrics", metrics);
  }, [ready, usesMetrics, metrics, post]);
  useEffect(() => {
    if (ready && audio) return subscribeAudio((f) => post("audio", f));
  }, [ready, audio, post]);
  useEffect(() => {
    if (ready && usesMedia) return subscribeMedia((m) => post("media", m));
  }, [ready, usesMedia, post]);
  useEffect(() => {
    if (!ready) return;
    let live = true;
    // Without a font the widget falls back to a system font, which is fine.
    for (const family of JSON.parse(familiesKey) as string[])
      fontFaces(family)
        .then((f) => {
          if (live && f) post("font", f, f.faces.map((x) => x.data));
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [ready, familiesKey, post]);
  return (
    <iframe
      ref={frame}
      className="code-frame"
      title={widget.name}
      sandbox="allow-scripts"
      {...(native ? { src: src ?? "about:blank" } : { srcDoc: doc })}
    />
  );
}
function blockReading(id: MetricId, metrics: Metrics | null, disk: string) {
  const r = readMetric(id, metrics, disk, networkPeak());
  return id === "network"
    ? `${r.value}  ${r.detail}`
    : `${r.label} ${r.value}`;
}
function historyKey(id: MetricId, metrics: Metrics | null, disk: string) {
  if (id !== "disk") return id;
  const d = metrics && pickDisk(metrics, disk);
  return d ? `disk:${d.mount}` : "";
}

/** Approximate height of one row, in ems, used to keep every row inside the widget. */
const rowEms = {
  bars: [3.1, 4.1],
  graph: [3.8, 4.8],
  text: [1.8, 1.8],
  rings: [5.2, 6.3],
} as const;

function SystemContent({
  widget,
  metrics,
  animate,
}: {
  widget: WidgetConfig;
  metrics: Metrics | null;
  animate: boolean;
}) {
  const peak = networkPeak();
  const readings = widget.metrics.map((id) =>
    readMetric(id, metrics, widget.disk, peak),
  );
  const style = widget.meterStyle;
  const cols =
    style === "rings"
      ? readings.length <= 4
        ? readings.length
        : Math.ceil(readings.length / 2)
      : 1;
  const rows = Math.ceil(readings.length / cols);
  const rowEm = rowEms[style][widget.showDetails ? 1 : 0];
  return (
    <div
      className={`system-content meter-${style}`}
      style={
        {
          "--fit": `calc((100cqh - 2 * var(--pad)) / ${rows * rowEm + (widget.showTitle ? 1.9 : 0)})`,
          "--cols": cols,
        } as CSSProperties
      }
    >
      {widget.showTitle && widget.title && (
        <div className="widget-eyebrow system-title">
          <span className="accent-mark" />
          {widget.title}
        </div>
      )}
      <div className="meters">
        {readings.map((r) => (
          <Meter
            key={r.id}
            reading={r}
            style={style}
            details={widget.showDetails}
            cores={metrics?.cores ?? []}
            series={metricHistory(historyKey(r.id, metrics, widget.disk))}
            animate={animate}
          />
        ))}
      </div>
    </div>
  );
}

function Meter({
  reading: r,
  style,
  details,
  cores,
  series,
  animate,
}: {
  reading: MetricReading;
  style: WidgetConfig["meterStyle"];
  details: boolean;
  cores: number[];
  series: number[];
  animate: boolean;
}) {
  const transition = { duration: animate ? 0.8 : 0, ease: "easeOut" } as const;
  const detail = details && r.detail && (
    <div className="meter-detail">{r.detail}</div>
  );
  if (style === "text")
    return (
      <div className="meter">
        <span className="meter-name">{r.label}</span>
        {details && r.detail ? (
          <span className="meter-detail">{r.detail}</span>
        ) : (
          <span />
        )}
        <span className="meter-value">{r.value}</span>
      </div>
    );
  if (style === "rings") {
    const percent = r.percent ?? 0;
    // Split "42%" or "1.2 MB/s" into a large number and a small unit. Uptime stays whole.
    const [, number, unit] =
      (r.id !== "uptime" && /^(?:[↓↑]\s)?([\d.,]+)\s?(%|[KMGT]?B\/s)$/.exec(r.value)) ||
      [null, r.value, ""];
    return (
      <div className="meter">
        <div className="ring-dial">
          {r.id === "cores" ? (
            <CoreColumns cores={cores} />
          ) : (
            <>
              <svg viewBox="0 0 44 44" aria-hidden="true">
                <circle className="ring-track" cx="22" cy="22" r="19" />
                {r.percent !== null && (
                  <motion.circle
                    className="ring-fill"
                    cx="22"
                    cy="22"
                    r="19"
                    pathLength={100}
                    initial={false}
                    animate={{ strokeDasharray: `${percent} 100` }}
                    transition={transition}
                  />
                )}
              </svg>
              <div className="ring-value">
                <strong>{number}</strong>
                {unit && (
                  <small className={unit === "%" ? "percent" : ""}>{unit}</small>
                )}
              </div>
            </>
          )}
        </div>
        <div className="meter-name">
          {r.id === "network" ? "Network ↓" : r.label}
          {r.id === "cores" && <span className="meter-value"> {r.value}</span>}
        </div>
        {detail}
      </div>
    );
  }
  return (
    <div className="meter">
      <div className="meter-label">
        <span className="meter-name">{r.label}</span>
        <span className="meter-value">{r.value}</span>
      </div>
      {r.id === "cores" ? (
        <CoreColumns cores={cores} />
      ) : style === "graph" ? (
        r.percent !== null && (
          <Sparkline
            values={series}
            max={r.id === "network" ? Math.max(256 * 1024, ...series) : 100}
          />
        )
      ) : (
        r.percent !== null && (
          <div className="meter-track">
            <motion.div
              initial={false}
              animate={{ width: `${r.percent}%` }}
              transition={transition}
            />
          </div>
        )
      )}
      {detail}
    </div>
  );
}

function CoreColumns({ cores }: { cores: number[] }) {
  return (
    <div className="core-columns" aria-hidden="true">
      {(cores.length ? cores : Array<number>(8).fill(0)).map((c, i) => (
        <span key={i}>
          <i style={{ height: `${Math.max(4, Math.min(100, c))}%` }} />
        </span>
      ))}
    </div>
  );
}

function Sparkline({ values, max }: { values: number[]; max: number }) {
  const n = 60;
  const padded = [...Array<number>(Math.max(0, n - values.length)).fill(NaN), ...values];
  const points = padded
    .map((v, i) =>
      Number.isNaN(v)
        ? null
        : `${(i / (n - 1)) * 100},${20 - (Math.min(v, max) / max) * 19}`,
    )
    .filter(Boolean) as string[];
  if (points.length < 2) return <div className="sparkline" />;
  const first = points[0].split(",")[0];
  return (
    <svg
      className="sparkline"
      viewBox="0 0 100 20"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        className="sparkline-area"
        d={`M${first},20 L${points.join(" L")} L100,20 Z`}
      />
      <polyline
        className="sparkline-line"
        points={points.join(" ")}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/**
 * Renders a widget at its real desktop size and scales it to fit the box,
 * so previews match the desktop instead of reflowing.
 */
export function ScaledPreview({
  widget,
  metrics,
  maxScale = 1,
  className = "",
  children,
  onCodeError,
  ...rest
}: {
  widget: WidgetConfig;
  metrics: Metrics | null;
  maxScale?: number;
  className?: string;
  children?: ReactNode;
  onCodeError?: (error: CodeError | null) => void;
} & HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () =>
      setBox({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const scale = box.width
    ? Math.min(maxScale, box.width / widget.width, box.height / widget.height)
    : 0;
  return (
    <div ref={ref} className={`scaled-preview ${className}`}>
      <div
        className="scaled-preview-item"
        {...rest}
        style={{
          width: widget.width,
          height: widget.height,
          transform: `translate(-50%, -50%) scale(${scale})`,
          visibility: scale ? undefined : "hidden",
          borderRadius: widget.appearance.radius,
        }}
      >
        <WidgetFace widget={widget} metrics={metrics} onCodeError={onCodeError} />
        {children}
      </div>
    </div>
  );
}
