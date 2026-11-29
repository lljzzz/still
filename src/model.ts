export type WidgetKind = "clock" | "system" | "custom" | "code";
export type BlurMode = "off" | "wallpaper" | "acrylic";
export type MetricId =
  | "cpu"
  | "cores"
  | "memory"
  | "swap"
  | "disk"
  | "network"
  | "uptime";
export type MeterStyle = "bars" | "rings" | "graph" | "text";
export type DateFormat = "long" | "medium" | "short" | "numeric" | "iso";
export type BlockType =
  | "text"
  | "time"
  | "date"
  | "cpu"
  | "memory"
  | "swap"
  | "disk"
  | "network"
  | "uptime";

export interface Appearance {
  accent: string;
  background: string;
  textColor: string;
  opacity: number;
  /** Blur strength in px. Used by the wallpaper blur. */
  blur: number;
  blurMode: BlurMode;
  radius: number;
  font: string;
  scale: number;
  animations: boolean;
  borderWidth: number;
  borderColor: string;
  borderOpacity: number;
  align: "left" | "center" | "right";
  fontWeight: number;
  padding: number;
  /** Opacity of secondary text such as labels and dates. */
  mutedOpacity: number;
  textShadow: boolean;
  /** Accent dots before labels. */
  markers: boolean;
}
export type FieldType = "number" | "color" | "toggle" | "text" | "select" | "font";
export type FieldValue = number | string | boolean;
/** A setting a code widget's author exposes in the editor. */
export interface CodeField {
  key: string;
  label: string;
  type: FieldType;
  default: FieldValue;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
}
export type CodePermission = "audio" | "metrics" | "media" | "playback";
export const codePermissions: CodePermission[] = ["audio", "metrics", "media", "playback"];
/** How permissions are named in the app, in this order. */
export const permissionNames: Record<CodePermission, string> = {
  audio: "Audio",
  metrics: "System metrics",
  media: "Now playing",
  playback: "Playback control",
};
/** Fonts that ship with Still. Imported fonts are named "font-<id>". */
export const builtinFontFamilies = ["Manrope", "DM Sans", "Consolas"];
export interface WidgetCode {
  html: string;
  css: string;
  js: string;
  fields: CodeField[];
  permissions: CodePermission[];
}
export interface WidgetBlock {
  type: BlockType;
  text?: string;
  size?: number;
}
/** Content options. Packages may set any of these through `options`. */
export interface WidgetOptions {
  showSeconds: boolean;
  hour24: boolean;
  showDay: boolean;
  showDate: boolean;
  secondsBar: boolean;
  dateFormat: DateFormat;
  leadingZero: boolean;
  metrics: MetricId[];
  meterStyle: MeterStyle;
  title: string;
  showTitle: boolean;
  showDetails: boolean;
  /** Mount point shown by the disk metric. Empty means the system drive. */
  disk: string;
}
export interface WidgetConfig extends WidgetOptions {
  id: string;
  kind: WidgetKind;
  name: string;
  enabled: boolean;
  clickThrough: boolean;
  alwaysOnTop: boolean;
  /** Locked widgets can't be dragged, and code widgets get the mouse. */
  locked: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  appearance: Appearance;
  blocks: WidgetBlock[];
  author: string;
  description: string;
  /** Where the widget was installed from, e.g. `builtin:clock` or `catalog:big-clock`. */
  source: string;
  code: WidgetCode;
  /** Current values of the code's fields, by key. */
  values: Record<string, FieldValue>;
}
export interface FontAsset {
  id: string;
  name: string;
  family: string;
}
export interface Settings {
  closeToTray: boolean;
  autoUpdate: boolean;
  shortcuts: Record<string, string>;
  catalogUrl: string;
  audioOutput: string;
}
export interface Config {
  schemaVersion: 3;
  widgets: Record<string, WidgetConfig>;
  fonts: FontAsset[];
  settings: Settings;
  /** Saved desktops: a set of widgets with their settings and positions. */
  setups: Setup[];
}
export interface Setup {
  id: string;
  name: string;
  /** When it was last saved, in Unix milliseconds. */
  saved: number;
  widgets: WidgetConfig[];
}
/** A setup saved to a file, with the imported fonts its widgets use. */
export interface SetupFile {
  format: "still-setup";
  version: 1;
  name: string;
  widgets: WidgetConfig[];
  fonts: { family: string; name: string; data: string }[];
}
export const setupLimits = { setups: 32, name: 60, widgets: 64, fileBytes: 40 * 1024 * 1024 };

/** Imported fonts (not the built-in ones) that these widgets use. */
export function fontsUsed(widgets: WidgetConfig[]) {
  const used = new Set<string>();
  for (const w of widgets) {
    if (w.appearance.font.startsWith("font-")) used.add(w.appearance.font);
    for (const f of w.code.fields) {
      const v = w.values[f.key];
      if (f.type === "font" && typeof v === "string" && v.startsWith("font-")) used.add(v);
    }
  }
  return [...used];
}
/** The same widgets, with font names swapped as `names` says. */
export function renameFonts(widgets: WidgetConfig[], names: Map<string, string>) {
  const swap = (f: string) => names.get(f) ?? f;
  return widgets.map((w) => ({
    ...w,
    appearance: { ...w.appearance, font: swap(w.appearance.font) },
    values: Object.fromEntries(
      Object.entries(w.values).map(([k, v]) => [
        k,
        typeof v === "string" && w.code.fields.some((f) => f.key === k && f.type === "font")
          ? swap(v)
          : v,
      ]),
    ),
  }));
}
/** Why a file can't be imported as a setup, or null when it looks right. */
export function checkSetupFile(file: unknown): string | null {
  const f = file as Partial<SetupFile> | null;
  if (!f || typeof f !== "object" || f.format !== "still-setup" || f.version !== 1)
    return "Choose a Still setup file.";
  if (typeof f.name !== "string" || !f.name.trim() || f.name.length > setupLimits.name)
    return "The setup needs a name of up to 60 characters.";
  if (!Array.isArray(f.widgets) || !f.widgets.length || f.widgets.length > setupLimits.widgets)
    return "A setup holds 1 to 64 widgets.";
  if (f.widgets.some((w) => !w || typeof w !== "object" || !["clock", "system", "custom", "code"].includes(w.kind)))
    return "This setup has a widget type Still doesn't know.";
  if (!Array.isArray(f.fonts) || f.fonts.some((x) => typeof x?.family !== "string" || typeof x?.data !== "string"))
    return "This setup's fonts are damaged.";
  return null;
}
export interface WidgetPackage {
  format: "still-widget";
  version: 1;
  name: string;
  author: string;
  description: string;
  kind: WidgetKind;
  appearance?: Partial<Appearance>;
  blocks?: WidgetBlock[];
  options?: Partial<WidgetOptions>;
  width?: number;
  height?: number;
  tags?: string[];
  code?: Partial<WidgetCode>;
}
export interface DiskMetric {
  mount: string;
  name: string;
  used: number;
  total: number;
}
export interface Metrics {
  cpu: number;
  cores: number[];
  usedMemory: number;
  totalMemory: number;
  usedSwap: number;
  totalSwap: number;
  disks: DiskMetric[];
  /** Bytes per second. */
  netDown: number;
  netUp: number;
  /** Seconds since boot. */
  uptime: number;
}
export type WidgetPatch = Partial<
  Omit<
    WidgetConfig,
    "appearance" | "id" | "kind" | "x" | "y" | "width" | "height"
  >
> & { appearance?: Partial<Appearance> };

export const emptyCode: WidgetCode = {
  html: "",
  css: "",
  js: "",
  fields: [],
  permissions: [],
};
export const codeLimitBytes = 128 * 1024;
export const limits = {
  minWidth: 120,
  maxWidth: 1600,
  minHeight: 60,
  maxHeight: 1200,
  blocks: 12,
  widgets: 64,
};
export const metricIds: MetricId[] = [
  "cpu",
  "cores",
  "memory",
  "swap",
  "disk",
  "network",
  "uptime",
];
export const metricNames: Record<MetricId, string> = {
  cpu: "CPU",
  cores: "CPU cores",
  memory: "Memory",
  swap: "Swap",
  disk: "Disk",
  network: "Network",
  uptime: "Uptime",
};
export const blockTypes: BlockType[] = [
  "text",
  "time",
  "date",
  "cpu",
  "memory",
  "swap",
  "disk",
  "network",
  "uptime",
];
export const blockNames: Record<BlockType, string> = {
  text: "Text",
  time: "Time",
  date: "Date",
  cpu: "CPU",
  memory: "Memory",
  swap: "Swap",
  disk: "Disk",
  network: "Network",
  uptime: "Uptime",
};
export const optionKeys: (keyof WidgetOptions)[] = [
  "showSeconds",
  "hour24",
  "showDay",
  "showDate",
  "secondsBar",
  "dateFormat",
  "leadingZero",
  "metrics",
  "meterStyle",
  "title",
  "showTitle",
  "showDetails",
  "disk",
];
export const defaultAppearance: Appearance = {
  accent: "#b8cba2",
  background: "#181d19",
  textColor: "#eef1e6",
  opacity: 0.68,
  blur: 16,
  blurMode: "off",
  radius: 16,
  font: "Manrope",
  scale: 1,
  animations: true,
  borderWidth: 0,
  borderColor: "#ffffff",
  borderOpacity: 0.15,
  align: "left",
  fontWeight: 400,
  padding: 24,
  mutedOpacity: 0.75,
  textShadow: false,
  markers: true,
};
export const defaultOptions: WidgetOptions = {
  showSeconds: true,
  hour24: true,
  showDay: true,
  showDate: true,
  secondsBar: true,
  dateFormat: "long",
  leadingZero: true,
  metrics: ["cpu", "memory"],
  meterStyle: "bars",
  title: "System",
  showTitle: true,
  showDetails: true,
  disk: "",
};
export const defaultSettings: Settings = {
  closeToTray: true,
  autoUpdate: true,
  shortcuts: {
    widgets: "Ctrl+1",
    market: "Ctrl+2",
    settings: "Ctrl+,",
    toggleWidgets: "Ctrl+Shift+H",
    nextWidget: "Alt+ArrowDown",
    previousWidget: "Alt+ArrowUp",
    widgetMenu: "Shift+F10",
  },
  audioOutput: "default",
  catalogUrl: "",
};
/** Widgets that ship with the app and work offline. */
export const builtins: { id: string; package: WidgetPackage }[] = [
  {
    id: "clock",
    package: {
      format: "still-widget",
      version: 1,
      name: "Clock & date",
      author: "Still",
      description: "Digital clock with the day, date and optional seconds.",
      kind: "clock",
    },
  },
  {
    id: "system",
    package: {
      format: "still-widget",
      version: 1,
      name: "System monitor",
      author: "Still",
      description:
        "CPU, memory, disk and network usage. Choose the metrics and the meter style.",
      kind: "system",
      height: 260,
      options: { metrics: ["cpu", "memory", "disk", "network"] },
    },
  },
];
/** @deprecated Kept for older imports; use `builtins`. */
export const catalog: WidgetPackage[] = builtins.map((b) => b.package);

function baseWidget(
  kind: WidgetKind,
  id: string,
): Omit<WidgetConfig, "name" | "author" | "description"> {
  return {
    id,
    kind,
    enabled: true,
    clickThrough: false,
    alwaysOnTop: false,
    locked: false,
    x: 80,
    y: kind === "system" ? 360 : 100,
    width: 360,
    height: kind === "system" ? 220 : 230,
    appearance: { ...defaultAppearance },
    ...structuredClone(defaultOptions),
    blocks: [],
    source: "",
    code: structuredClone(emptyCode),
    values: {},
  };
}
export function makeWidget(
  pkg: WidgetPackage,
  id: string,
  source = "",
): WidgetConfig {
  const base = baseWidget(pkg.kind, id);
  const options = Object.fromEntries(
    Object.entries(pkg.options ?? {}).filter(([k]) =>
      optionKeys.includes(k as keyof WidgetOptions),
    ),
  );
  return {
    ...base,
    ...options,
    name: pkg.name,
    author: pkg.author,
    description: pkg.description,
    width: clamp(pkg.width ?? base.width, limits.minWidth, limits.maxWidth),
    height: clamp(pkg.height ?? base.height, limits.minHeight, limits.maxHeight),
    appearance: migrateAppearance({ ...defaultAppearance, ...pkg.appearance }),
    blocks: structuredClone(pkg.blocks ?? []),
    source,
    code: { ...structuredClone(emptyCode), ...structuredClone(pkg.code ?? {}) },
  };
}
export const defaults: Config = {
  schemaVersion: 3,
  settings: structuredClone(defaultSettings),
  fonts: [],
  setups: [],
  widgets: {
    clock: makeWidget(builtins[0].package, "clock", "builtin:clock"),
    system: makeWidget(builtins[1].package, "system", "builtin:system"),
  },
};
/** Version 2 stored blur as a boolean that meant Windows acrylic. */
export function migrateAppearance(
  a: Partial<Appearance> & { blur?: number | boolean },
): Appearance {
  const next = { ...defaultAppearance, ...a } as Appearance & {
    blur: number | boolean;
  };
  if (typeof next.blur === "boolean") {
    next.blurMode = next.blur ? "acrylic" : "off";
    next.blur = defaultAppearance.blur;
  }
  return next as Appearance;
}
export function migrateConfig(raw: Config): Config {
  return {
    ...defaults,
    ...raw,
    schemaVersion: 3,
    settings: {
      ...defaultSettings,
      ...raw.settings,
      shortcuts: { ...defaultSettings.shortcuts, ...raw.settings?.shortcuts },
    },
    fonts: raw.fonts ?? [],
    setups: raw.setups ?? [],
    widgets: Object.fromEntries(
      Object.entries(raw.widgets).map(([id, w]) => {
        const base: WidgetConfig = {
          ...baseWidget(w.kind, id),
          name: "",
          author: "",
          description: "",
        };
        // Before 0.3, widgets didn't record where they came from.
        const source =
          w.source ??
          (["", "Still"].includes(w.author ?? "") && w.kind !== "custom"
            ? `builtin:${w.kind}`
            : "");
        return [
          id,
          {
            ...base,
            ...w,
            source,
            code: { ...structuredClone(emptyCode), ...w.code },
            values: w.values ?? {},
            appearance: migrateAppearance(w.appearance ?? {}),
          },
        ];
      }),
    ),
  };
}
export function applyPatch(
  config: Config,
  id: string,
  patch: WidgetPatch,
): Config {
  const previous = config.widgets[id];
  return {
    ...config,
    widgets: {
      ...config.widgets,
      [id]: {
        ...previous,
        ...patch,
        appearance: { ...previous.appearance, ...patch.appearance },
      },
    },
  };
}
/** Light client-side check; the Rust engine validates every install. */
export function checkPackage(p: unknown): string | null {
  const pkg = p as WidgetPackage;
  if (!pkg || typeof pkg !== "object") return "Choose a Still widget package.";
  if (pkg.format !== "still-widget" || pkg.version !== 1)
    return "Choose a Still widget package.";
  if (!["clock", "system", "custom", "code"].includes(pkg.kind))
    return "This package uses an unsupported widget type.";
  if (typeof pkg.name !== "string" || !pkg.name.trim() || pkg.name.length > 80)
    return "The package needs a name of 80 characters or fewer.";
  if (pkg.kind === "custom" && !pkg.blocks?.length)
    return "Custom widgets need at least one block.";
  if (pkg.kind === "code") {
    const c = pkg.code ?? {};
    if (!c.html?.trim() && !c.js?.trim())
      return "Code widgets need HTML or JavaScript.";
    const size = [c.html, c.css, c.js].reduce((n, t) => n + (t?.length ?? 0), 0);
    if (size > codeLimitBytes) return "Widget code must be smaller than 128 KB.";
    if (c.permissions?.some((x) => !codePermissions.includes(x)))
      return "Code widgets can ask for audio, metrics, now playing and playback control only.";
  }
  if ((pkg.blocks?.length ?? 0) > limits.blocks)
    return `Packages can contain up to ${limits.blocks} blocks.`;
  if (pkg.blocks?.some((b) => !blockTypes.includes(b.type)))
    return "This package uses an unsupported block.";
  const unknown = Object.keys(pkg.options ?? {}).find(
    (k) => !optionKeys.includes(k as keyof WidgetOptions),
  );
  if (unknown) return `Unsupported package option: ${unknown}`;
  return null;
}
export function packageFromWidget(w: WidgetConfig): WidgetPackage {
  const appearance = { ...w.appearance };
  if (appearance.font.startsWith("font-")) appearance.font = "Manrope";
  const options = Object.fromEntries(
    optionKeys.map((k) => [k, w[k]]),
  ) as Partial<WidgetOptions>;
  return {
    format: "still-widget",
    version: 1,
    name: w.name,
    author: w.author || "Local",
    description: w.description,
    kind: w.kind,
    width: Math.round(w.width),
    height: Math.round(w.height),
    appearance,
    options,
    ...(w.blocks.length ? { blocks: w.blocks } : {}),
    // The current settings become the defaults for whoever installs the export.
    ...(w.kind === "code"
      ? {
          code: {
            ...w.code,
            fields: w.code.fields.map((f) => ({
              ...f,
              default: w.values[f.key] ?? f.default,
            })),
          },
        }
      : {}),
  };
}
/** Field values with defaults filled in for anything the user hasn't changed. */
export function fieldValues(w: Pick<WidgetConfig, "code" | "values">) {
  return Object.fromEntries(
    w.code.fields.map((f) => [f.key, w.values[f.key] ?? f.default]),
  ) as Record<string, FieldValue>;
}
export function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}
export function formatMemory(bytes: number) {
  return (bytes / 1024 ** 3).toFixed(1);
}
export function formatBytes(bytes: number) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = bytes,
    i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}
export function formatRate(bytesPerSecond: number) {
  return `${formatBytes(bytesPerSecond)}/s`;
}
export function formatUptime(seconds: number) {
  const d = Math.floor(seconds / 86400),
    h = Math.floor((seconds % 86400) / 3600),
    m = Math.floor((seconds % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}
export function clockParts(date: Date, hour24: boolean, leadingZero = true) {
  const hour = date.getHours();
  const h = hour24 ? hour : hour % 12 || 12;
  return {
    time: `${leadingZero ? String(h).padStart(2, "0") : h}:${String(date.getMinutes()).padStart(2, "0")}`,
    seconds: String(date.getSeconds()).padStart(2, "0"),
    period: hour < 12 ? "AM" : "PM",
  };
}
export function formatDate(date: Date, format: DateFormat) {
  switch (format) {
    case "medium":
      return date.toLocaleDateString("en", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
    case "short":
      return date.toLocaleDateString("en", { month: "short", day: "numeric" });
    case "numeric":
      return date.toLocaleDateString(undefined);
    case "iso":
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    default:
      return date.toLocaleDateString("en", {
        month: "long",
        day: "numeric",
        year: "numeric",
      });
  }
}
export interface MetricReading {
  id: MetricId;
  label: string;
  value: string;
  /** 0–100, or null when the metric has no natural scale. */
  percent: number | null;
  detail: string;
}
export function pickDisk(m: Metrics, mount: string) {
  return (
    m.disks.find((d) => d.mount === mount) ??
    m.disks.find((d) => /^c:/i.test(d.mount)) ??
    m.disks[0]
  );
}
/** Network has no fixed maximum, so its meter follows the recent peak. */
export function readMetric(
  id: MetricId,
  m: Metrics | null,
  disk = "",
  networkPeak = 0,
): MetricReading {
  const empty = { id, label: metricNames[id], value: "—", percent: 0, detail: "" };
  if (!m) return empty;
  const pct = (used: number, total: number) =>
    total > 0 ? (used / total) * 100 : 0;
  switch (id) {
    case "cpu":
      return {
        id,
        label: "CPU",
        value: `${Math.round(m.cpu)}%`,
        percent: m.cpu,
        detail: m.cores.length ? `${m.cores.length} threads` : "Processor",
      };
    case "cores": {
      const peak = m.cores.length ? Math.max(...m.cores) : 0;
      return {
        id,
        label: "Cores",
        value: `${Math.round(peak)}%`,
        percent: peak,
        detail: "Busiest thread",
      };
    }
    case "memory":
      return {
        id,
        label: "Memory",
        value: `${Math.round(pct(m.usedMemory, m.totalMemory))}%`,
        percent: pct(m.usedMemory, m.totalMemory),
        detail: `${formatMemory(m.usedMemory)} / ${formatMemory(m.totalMemory)} GB`,
      };
    case "swap":
      return {
        id,
        label: "Swap",
        value: m.totalSwap ? `${Math.round(pct(m.usedSwap, m.totalSwap))}%` : "Off",
        percent: pct(m.usedSwap, m.totalSwap),
        detail: m.totalSwap
          ? `${formatMemory(m.usedSwap)} / ${formatMemory(m.totalSwap)} GB`
          : "No swap file",
      };
    case "disk": {
      const d = pickDisk(m, disk);
      if (!d) return { ...empty, detail: "No drives" };
      return {
        id,
        label: d.mount.replace(/\\$/, ""),
        value: `${Math.round(pct(d.used, d.total))}%`,
        percent: pct(d.used, d.total),
        detail: `${formatBytes(d.used)} / ${formatBytes(d.total)}`,
      };
    }
    case "network":
      return {
        id,
        label: "Network",
        value: `↓ ${formatRate(m.netDown)}`,
        percent: clamp(
          (m.netDown / Math.max(networkPeak, m.netDown, 256 * 1024)) * 100,
          0,
          100,
        ),
        detail: `↑ ${formatRate(m.netUp)}`,
      };
    case "uptime":
      return {
        id,
        label: "Uptime",
        value: formatUptime(m.uptime),
        percent: null,
        detail: `Since ${new Date(Date.now() - m.uptime * 1000).toLocaleString("en", { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false })}`,
      };
  }
}
export function shortcutFromEvent(
  e: Pick<KeyboardEvent, "key" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">,
): string {
  if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return "";
  const key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  return [
    e.ctrlKey ? "Ctrl" : "",
    e.altKey ? "Alt" : "",
    e.shiftKey ? "Shift" : "",
    e.metaKey ? "Meta" : "",
    key,
  ]
    .filter(Boolean)
    .join("+");
}
