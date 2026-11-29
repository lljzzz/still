import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import manrope400 from "@fontsource/manrope/files/manrope-latin-400-normal.woff2?url";
import manrope500 from "@fontsource/manrope/files/manrope-latin-500-normal.woff2?url";
import manrope600 from "@fontsource/manrope/files/manrope-latin-600-normal.woff2?url";
import dmSans400 from "@fontsource/dm-sans/files/dm-sans-latin-400-normal.woff2?url";
import dmSans500 from "@fontsource/dm-sans/files/dm-sans-latin-500-normal.woff2?url";
import {
  applyPatch,
  defaults,
  migrateConfig,
  makeWidget,
  checkPackage,
  checkSetupFile,
  fontsUsed,
  renameFonts,
  setupLimits,
  type Setup,
  type SetupFile,
  limits,
  type Config,
  type Metrics,
  type WidgetPatch,
  type Settings,
  type WidgetPackage,
  type FontAsset,
} from "./model";
export const native = isTauri();
/** The browser preview has no system access, so development builds feed it sample metrics. */
export const sampleMetrics = !native && import.meta.env.DEV;
let state: Config = structuredClone(defaults),
  metrics: Metrics | null = null,
  error = "",
  pending = 0,
  changeVersion = 0;
const subscribers = new Set<() => void>();
const notify = () => subscribers.forEach((fn) => fn());
let queue = Promise.resolve();
let ready: Promise<void> | undefined;
/** Imported fonts being loaded or loaded, by family. */
const fontLoads = new Map<string, Promise<void>>();
/** Raw bytes of imported fonts, kept so code widgets can load them too. */
const fontBytes = new Map<string, ArrayBuffer>();

/** Recent samples for graph meters, newest last. */
const HISTORY = 60;
const history = new Map<string, number[]>();
function record(key: string, value: number) {
  const series = history.get(key) ?? [];
  series.push(value);
  if (series.length > HISTORY) series.shift();
  history.set(key, series);
}
function receiveMetrics(m: Metrics) {
  metrics = m;
  record("cpu", m.cpu);
  record("cores", m.cores.length ? Math.max(...m.cores) : 0);
  record("memory", m.totalMemory ? (m.usedMemory / m.totalMemory) * 100 : 0);
  record("swap", m.totalSwap ? (m.usedSwap / m.totalSwap) * 100 : 0);
  record("network", m.netDown);
  record("networkUp", m.netUp);
  for (const d of m.disks)
    record(`disk:${d.mount}`, d.total ? (d.used / d.total) * 100 : 0);
  notify();
}
export function metricHistory(key: string): number[] {
  return history.get(key) ?? [];
}
export function networkPeak() {
  return Math.max(0, ...metricHistory("network"));
}
function startSampleMetrics() {
  let cpu = 18,
    mem = 0.52,
    net = 400_000;
  const cores = Array.from({ length: 12 }, () => 10 + Math.random() * 30);
  const tick = () => {
    cpu = Math.max(3, Math.min(96, cpu + (Math.random() - 0.48) * 14));
    mem = Math.max(0.3, Math.min(0.9, mem + (Math.random() - 0.5) * 0.01));
    net = Math.max(0, net * (0.6 + Math.random() * 0.8) + (Math.random() < 0.15 ? 2e6 : 0));
    cores.forEach(
      (c, i) => (cores[i] = Math.max(1, Math.min(100, c + (Math.random() - 0.5) * 22))),
    );
    receiveMetrics({
      cpu,
      cores: [...cores],
      usedMemory: mem * 32 * 1024 ** 3,
      totalMemory: 32 * 1024 ** 3,
      usedSwap: 1.4 * 1024 ** 3,
      totalSwap: 6 * 1024 ** 3,
      disks: [
        { mount: "C:\\", name: "System", used: 612e9, total: 1000e9 },
        { mount: "D:\\", name: "Data", used: 1.1e12, total: 2e12 },
      ],
      netDown: net,
      netUp: net * 0.12,
      uptime: 3 * 86400 + 4 * 3600 + 720 + performance.now() / 1000,
    });
  };
  for (let i = 0; i < 40; i++) tick();
  setInterval(tick, 1000);
}
/**
 * Starts loading every imported font that isn't loaded yet. All loads start
 * right away, so anything that needs a font can wait for it in fontLoads.
 */
function loadFonts() {
  for (const font of state.fonts) {
    if (fontLoads.has(font.family)) continue;
    const load = (async () => {
      try {
        const data = native
          ? await invoke<number[]>("read_font", { id: font.id })
          : JSON.parse(localStorage.getItem(font.id) ?? "[]");
        const bytes = new Uint8Array(data);
        fontBytes.set(font.family, bytes.buffer.slice(0));
        const face = new FontFace(font.family, bytes);
        await face.load();
        document.fonts.add(face);
        notify();
      } catch (e) {
        fontLoads.delete(font.family);
        reportError(`Could not load ${font.name}: ${String(e)}`);
      }
    })();
    fontLoads.set(font.family, load);
  }
}
function receive(config: Config) {
  state = migrateConfig(config);
  loadFonts();
  notify();
}
// ---------- setups ----------

function setupMutation(command: string, args: Record<string, unknown>, local: () => Config) {
  return mutation(async () => receive(native ? await invoke<Config>(command, args) : local()));
}
const newId = (prefix: string, n: number) => `${prefix}-${Date.now()}${String(n).padStart(2, "0")}`;
const findSetup = (id: string) => {
  const setup = state.setups.find((s) => s.id === id);
  if (!setup) throw new Error("That setup no longer exists.");
  return setup;
};
/** Saves the widgets on the desktop as a new setup, or into `replace`. */
export function saveSetup(name: string, replace?: string) {
  return setupMutation("save_setup", { name, replace }, () => {
    const widgets = Object.values(state.widgets).map((w) => structuredClone(w));
    if (!widgets.length) throw new Error("Add a widget before saving a setup.");
    if (replace)
      return {
        ...state,
        setups: state.setups.map((s) => (s.id === replace ? { ...s, widgets, saved: Date.now() } : s)),
      };
    if (state.setups.length >= setupLimits.setups)
      throw new Error(`You can keep up to ${setupLimits.setups} setups.`);
    return {
      ...state,
      setups: [...state.setups, { id: newId("setup", 0), name: name.trim(), saved: Date.now(), widgets }],
    };
  });
}
export function renameSetup(id: string, name: string) {
  return setupMutation("rename_setup", { id, name }, () => ({
    ...state,
    setups: state.setups.map((s) => (s.id === id ? { ...s, name: name.trim() } : s)),
  }));
}
export function deleteSetup(id: string) {
  return setupMutation("delete_setup", { id }, () => ({
    ...state,
    setups: state.setups.filter((s) => s.id !== id),
  }));
}
/** Replaces the widgets on the desktop with the ones in a setup. */
export function applySetup(id: string) {
  return setupMutation("apply_setup", { id }, () => ({
    ...state,
    widgets: Object.fromEntries(
      findSetup(id).widgets.map((w, i) => {
        const id = newId(w.kind, i);
        return [id, { ...structuredClone(w), id }];
      }),
    ),
  }));
}
function toBase64(data: ArrayBuffer) {
  const bytes = new Uint8Array(data);
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
function fromBase64(text: string) {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes.buffer;
}
/** A setup as a file, with the imported fonts its widgets use inside it. */
export async function setupFile(setup: Setup): Promise<SetupFile> {
  const fonts = [];
  for (const family of fontsUsed(setup.widgets)) {
    await fontLoads.get(family);
    const data = fontBytes.get(family);
    const font = state.fonts.find((f) => f.family === family);
    if (data && font) fonts.push({ family, name: font.name, data: toBase64(data) });
  }
  return { format: "still-setup", version: 1, name: setup.name, widgets: setup.widgets, fonts };
}
const sameBytes = (a: ArrayBuffer, b: ArrayBuffer) => {
  if (a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a),
    y = new Uint8Array(b);
  return x.every((v, i) => v === y[i]);
};
/**
 * Adds a setup from a file. Its fonts are imported unless the same font is
 * already installed. Returns the new setup's ID.
 */
export async function importSetup(file: SetupFile) {
  const problem = checkSetupFile(file);
  if (problem) throw new Error(problem);
  if (state.setups.length >= setupLimits.setups)
    throw new Error(`You can keep up to ${setupLimits.setups} setups.`);
  const names = new Map<string, string>();
  for (const font of file.fonts) {
    const data = fromBase64(font.data);
    await Promise.all([...fontLoads.values()]);
    const same = [...fontBytes].find(([, bytes]) => sameBytes(bytes, data));
    const family = same ? same[0] : (await importFontData(font.name, data))?.family;
    if (family) names.set(font.family, family);
  }
  const widgets = renameFonts(file.widgets, names);
  const before = new Set(state.setups.map((s) => s.id));
  await setupMutation("add_setup", { name: file.name, widgets }, () => ({
    ...state,
    setups: [
      ...state.setups,
      {
        id: newId("setup", 0),
        name: file.name.trim(),
        saved: Date.now(),
        widgets: widgets.map((w, i) => ({ ...w, id: newId(w.kind, i) })),
      },
    ],
  }));
  return state.setups.find((s) => !before.has(s.id))?.id;
}

export function reportError(e: unknown) {
  error = e instanceof Error ? e.message : String(e);
  notify();
}
export function clearError() {
  error = "";
  notify();
}
export function initialize() {
  if (ready) return ready;
  ready = (async () => {
    if (native) {
      await listen<Config>("config-changed", (e) => receive(e.payload));
      await listen<Metrics>("metrics", (e) => receiveMetrics(e.payload));
      await listen<string>("engine-error", (e) => reportError(e.payload));
      receive(await invoke<Config>("get_config"));
      const m = await invoke<Metrics>("get_metrics");
      if (m.totalMemory) receiveMetrics(m);
    } else {
      try {
        const saved = localStorage.getItem("still-preview");
        if (saved) receive(JSON.parse(saved));
      } catch {
        state = structuredClone(defaults);
      }
      if (sampleMetrics) startSampleMetrics();
    }
    notify();
  })().catch(reportError);
  return ready;
}
function mutation<T>(action: () => Promise<T>): Promise<T | undefined> {
  pending++;
  notify();
  let result: T | undefined;
  queue = queue
    .then(async () => {
      result = await action();
      changeVersion++;
      if (!native) localStorage.setItem("still-preview", JSON.stringify(state));
    })
    .catch(reportError)
    .finally(() => {
      pending--;
      notify();
    });
  return queue.then(() => result);
}
export function patchWidget(id: string, patch: WidgetPatch) {
  return mutation(async () => {
    receive(
      native
        ? await invoke<Config>("patch_widget", { id, patch })
        : applyPatch(state, id, patch),
    );
  });
}
export function saveSettings(settings: Settings) {
  return mutation(async () => {
    if (
      new Set(
        Object.values(settings.shortcuts)
          .filter(Boolean)
          .map((x) => x.toLowerCase()),
      ).size !== Object.values(settings.shortcuts).filter(Boolean).length
    )
      throw new Error("That shortcut is already assigned.");
    receive(
      native
        ? await invoke<Config>("update_settings", { settings })
        : { ...state, settings },
    );
  });
}
export function installWidget(packageData: WidgetPackage, source = "") {
  return mutation(async () => {
    const problem = checkPackage(packageData);
    if (problem) throw new Error(problem);
    if (native)
      return await invoke<string>("install_widget", {
        package: packageData,
        source,
      });
    if (Object.keys(state.widgets).length >= limits.widgets)
      throw new Error(`The widget limit is ${limits.widgets}.`);
    const id = `${packageData.kind}-${Date.now()}`;
    state = {
      ...state,
      widgets: { ...state.widgets, [id]: makeWidget(packageData, id, source) },
    };
    return id;
  });
}
export function uninstallWidget(id: string) {
  return mutation(async () => {
    if (native) receive(await invoke<Config>("uninstall_widget", { id }));
    else {
      const widgets = { ...state.widgets };
      delete widgets[id];
      receive({ ...state, widgets });
    }
  });
}
export async function importFont(file: File) {
  if (file.size > 8 * 1024 * 1024)
    throw new Error("Choose a font smaller than 8 MB.");
  return importFontData(file.name, await file.arrayBuffer());
}
async function importFontData(name: string, data: ArrayBuffer) {
  const test = new FontFace("font-validation", data);
  await test.load();
  return mutation(async () => {
    let font: FontAsset;
    const file = { name };
    if (native)
      font = await invoke<FontAsset>("import_font", {
        name: file.name,
        data: Array.from(new Uint8Array(data)),
      });
    else {
      const id = `font-${Date.now()}`;
      font = { id, family: id, name: file.name };
      localStorage.setItem(
        id,
        JSON.stringify(Array.from(new Uint8Array(data))),
      );
      receive({ ...state, fonts: [...state.fonts, font] });
    }
    loadFonts();
    await fontLoads.get(font.family);
    return font;
  });
}
export function removeFont(id: string) {
  return mutation(async () => {
    if (Object.values(state.widgets).some((w) => w.appearance.font === id))
      throw new Error("Choose another font for widgets using this font first.");
    if (native) receive(await invoke<Config>("remove_font", { id }));
    else {
      localStorage.removeItem(id);
      receive({ ...state, fonts: state.fonts.filter((f) => f.id !== id) });
    }
  });
}
export async function flushSettings() {
  if (native) await invoke("flush_settings");
}
export function useEngine() {
  const [, render] = useState(0);
  useEffect(() => {
    const cb = () => render((n) => n + 1);
    subscribers.add(cb);
    void initialize();
    return () => {
      subscribers.delete(cb);
    };
  }, []);
  return { config: state, metrics, error, pending, changeVersion };
}
export async function command<T = void>(
  name: string,
  args?: Record<string, unknown>,
): Promise<T | undefined> {
  if (!native) return;
  try {
    return await invoke<T>(name, args);
  } catch (e) {
    reportError(e);
  }
}

export interface WallpaperInfo {
  available: boolean;
  style: "fill" | "fit" | "stretch" | "center" | "tile" | "span";
  color: string;
  stamp: number;
}
export interface Wallpaper extends WallpaperInfo {
  url: string;
  width: number;
  height: number;
}
let wallpaper: Promise<Wallpaper> | undefined;
/**
 * Loads the desktop wallpaper once per window. The image is downscaled
 * because it is only ever shown blurred; this keeps each widget's memory low.
 */
export function loadWallpaper(reload = false): Promise<Wallpaper> {
  if (wallpaper && !reload) return wallpaper;
  const previous = wallpaper;
  wallpaper = (async () => {
    const info = await invoke<WallpaperInfo>("get_wallpaper_info");
    if (!info.available) return { ...info, url: "", width: 0, height: 0 };
    const bytes = await invoke<ArrayBuffer>("get_wallpaper");
    const bitmap = await createImageBitmap(new Blob([bytes]));
    const { width, height } = bitmap;
    const factor = Math.min(1, 1280 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * factor);
    canvas.height = Math.round(height * factor);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not prepare the wallpaper"))), "image/jpeg", 0.9),
    );
    return { ...info, url: URL.createObjectURL(blob), width, height };
  })();
  void previous?.then((w) => w.url && URL.revokeObjectURL(w.url)).catch(() => {});
  return wallpaper;
}

export interface CatalogEntry {
  /** Stable identifier, stored on installed widgets as their source. */
  source: string;
  package: WidgetPackage;
  builtin: boolean;
  updated?: string;
}
export interface CatalogIndex {
  format: "still-catalog";
  version: 1;
  name?: string;
  updated?: string;
  widgets: { id: string; updated?: string; package: WidgetPackage }[];
}
/** The official catalog: github.com/lljzzz/still-widgets */
export const defaultCatalogUrl =
  "https://raw.githubusercontent.com/lljzzz/still-widgets/main/index.json";
/**
 * A development build reads ./registry instead when a checkout of the catalog
 * is there, so new widgets can be tried before they're published.
 */
export const devCatalogUrl =
  import.meta.env.DEV && __LOCAL_CATALOG__ ? "/registry/index.json" : "";
export function catalogAddress(settings: Settings) {
  return settings.catalogUrl.trim() || devCatalogUrl || defaultCatalogUrl;
}
export async function fetchCatalog(url: string, signal?: AbortSignal) {
  const response = await fetch(url, { signal, cache: "no-cache" });
  if (!response.ok)
    throw new Error(`The catalog returned ${response.status} ${response.statusText}`.trim());
  const text = await response.text();
  if (text.length > 4 * 1024 * 1024) throw new Error("The catalog is too large.");
  let index: CatalogIndex;
  try {
    index = JSON.parse(text);
  } catch {
    throw new Error("The catalog address doesn't point to a catalog file.");
  }
  if (index?.format !== "still-catalog" || !Array.isArray(index.widgets))
    throw new Error("The catalog address doesn't point to a catalog file.");
  const entries: CatalogEntry[] = [];
  let skipped = 0;
  for (const item of index.widgets.slice(0, 500)) {
    if (
      typeof item?.id !== "string" ||
      !/^[a-z0-9][a-z0-9-]{0,63}$/.test(item.id) ||
      checkPackage(item.package)
    ) {
      skipped++;
      continue;
    }
    entries.push({
      source: `catalog:${item.id}`,
      package: item.package,
      builtin: false,
      updated: item.updated,
    });
  }
  return { entries, skipped, updated: index.updated, name: index.name };
}

/** Stores a code widget document in the app and returns the token it's served under. */
export function stageCode(document: string) {
  return invoke<string>("stage_code", { document });
}

export interface AudioFrame {
  level: number;
  peak: number;
  bands: number[];
  wave: number[];
}
const audioListeners = new Set<(frame: AudioFrame) => void>();
let audioStop: (() => void) | null = null;
let audioWanted = false;
function setAudioWanted(wanted: boolean) {
  if (wanted === audioWanted) return;
  audioWanted = wanted;
  if (!wanted) {
    audioStop?.();
    audioStop = null;
  }
  if (native) {
    void initialize().then(() =>
      invoke("audio_subscribe", { active: wanted }).catch(reportError),
    );
    if (wanted) {
      let off: UnlistenFn | null = null;
      let stopped = false;
      void listen<AudioFrame>("audio", (e) =>
        audioListeners.forEach((fn) => fn(e.payload)),
      ).then((fn) => (stopped ? fn() : (off = fn)));
      audioStop = () => {
        stopped = true;
        off?.();
      };
    }
  } else if (wanted && sampleMetrics) {
    audioStop = startSampleAudio((f) => audioListeners.forEach((fn) => fn(f)));
  }
}
if (native)
  // A reload leaves the previous page's subscription behind; clear it.
  void initialize().then(() => {
    if (!audioWanted) void invoke("audio_subscribe", { active: false }).catch(() => {});
  });
/** Listens to system audio. Capture runs only while something is subscribed. */
export function subscribeAudio(fn: (frame: AudioFrame) => void) {
  audioListeners.add(fn);
  setAudioWanted(true);
  return () => {
    audioListeners.delete(fn);
    if (!audioListeners.size) setAudioWanted(false);
  };
}
/** What's playing, from Windows' media controls. */
export interface MediaInfo {
  title: string;
  artist: string;
  album: string;
  /** The app playing it, like "Spotify". */
  app: string;
  playing: boolean;
  /** Seconds into the track at `updatedAt`. */
  position: number;
  /** Track length in seconds, or 0 when the app doesn't say. */
  duration: number;
  /** When `position` was true, in Unix milliseconds. */
  updatedAt: number;
  /** Album art as a data URL, or "". */
  art: string;
  /** Which controls the app accepts right now. */
  canPlayPause: boolean;
  canNext: boolean;
  canPrevious: boolean;
  canSeek: boolean;
}
const mediaListeners = new Set<(media: MediaInfo | null) => void>();
let mediaStop: (() => void) | null = null;
let mediaLatest: MediaInfo | null = null;
function setMediaWanted(wanted: boolean) {
  if (wanted === !!mediaStop) return;
  if (!wanted) {
    mediaStop?.();
    mediaStop = null;
    mediaLatest = null;
    if (native) void invoke("media_subscribe", { active: false }).catch(() => {});
    return;
  }
  const send = (m: MediaInfo | null) => {
    mediaLatest = m;
    mediaListeners.forEach((fn) => fn(m));
  };
  if (native) {
    let off: UnlistenFn | null = null;
    let stopped = false;
    void listen<MediaInfo | null>("media", (e) => send(e.payload)).then((fn) =>
      stopped ? fn() : (off = fn),
    );
    void initialize()
      .then(() => invoke<MediaInfo | null>("media_subscribe", { active: true }))
      .then((m) => !stopped && m && send(m))
      .catch(reportError);
    mediaStop = () => {
      stopped = true;
      off?.();
    };
  } else if (sampleMetrics) {
    mediaStop = startSampleMedia(send);
  } else {
    mediaStop = () => {};
  }
}
if (native)
  void initialize().then(() => {
    if (!mediaStop) void invoke("media_subscribe", { active: false }).catch(() => {});
  });
/**
 * Follows what's playing. Calls `fn` right away with the latest known state,
 * then whenever the song, play state or position changes.
 */
export function subscribeMedia(fn: (media: MediaInfo | null) => void) {
  mediaListeners.add(fn);
  const first = !mediaStop;
  setMediaWanted(true);
  if (!first) fn(mediaLatest);
  return () => {
    mediaListeners.delete(fn);
    if (!mediaListeners.size) setMediaWanted(false);
  };
}
export type MediaAction = "toggle" | "play" | "pause" | "next" | "previous" | "seek";
let sampleControl: ((action: MediaAction, position?: number) => void) | null = null;
/**
 * Asks the app that's playing to play, pause, skip or seek (`position` in
 * seconds). Resolves to whether the app accepted.
 */
export async function controlMedia(action: MediaAction, position?: number) {
  if (native) return invoke<boolean>("media_control", { action, position });
  sampleControl?.(action, position);
  return !!sampleControl;
}
const sampleTracks = [
  { title: "Slow Lights", artist: "Harbor Echo", album: "Night Drive", duration: 214 },
  { title: "Paper Moons", artist: "Vela North", album: "Low Tide", duration: 187 },
  { title: "Glass Rooms", artist: "Odd Weather", album: "Glass Rooms", duration: 242 },
];
/** A made-up player with three songs, so the browser preview has something to show. */
function startSampleMedia(emit: (m: MediaInfo) => void) {
  let index = 0;
  let playing = true;
  let position = 71;
  let at = Date.now();
  const current = () =>
    playing ? position + (Date.now() - at) / 1000 : position;
  const send = () => {
    position = current();
    at = Date.now();
    if (position >= sampleTracks[index].duration) {
      index = (index + 1) % sampleTracks.length;
      position = 0;
    }
    emit({
      ...sampleTracks[index],
      app: "Spotify",
      playing,
      position,
      updatedAt: at,
      art: "",
      canPlayPause: true,
      canNext: true,
      canPrevious: true,
      canSeek: true,
    });
  };
  sampleControl = (action, to) => {
    position = current();
    at = Date.now();
    if (action === "toggle") playing = !playing;
    else if (action === "play") playing = true;
    else if (action === "pause") playing = false;
    else if (action === "next") {
      index = (index + 1) % sampleTracks.length;
      position = 0;
    } else if (action === "previous") {
      // Like most players: back to the start first, then the previous song.
      if (position < 3) index = (index + sampleTracks.length - 1) % sampleTracks.length;
      position = 0;
    } else if (action === "seek" && to !== undefined)
      position = Math.max(0, Math.min(sampleTracks[index].duration, to));
    send();
  };
  send();
  // Move on at the end of a song, and re-send now and then like a real app.
  let ticks = 0;
  const timer = setInterval(() => {
    if (++ticks % 15 === 0 || current() >= sampleTracks[index].duration) send();
  }, 1000);
  return () => {
    clearInterval(timer);
    sampleControl = null;
  };
}

/** A synthetic 120 bpm beat so the browser preview has something to show. */
function startSampleAudio(emit: (frame: AudioFrame) => void) {
  const started = performance.now();
  const timer = setInterval(() => {
    const t = (performance.now() - started) / 1000;
    const beat = Math.exp(-((t * 2) % 1) * 5);
    const bands = Array.from({ length: 48 }, (_, i) => {
      const x = i / 47;
      const shape = Math.exp(-x * 2.2) * 0.85 + 0.15 * Math.sin(t * 3 + i * 0.7) ** 2;
      return Math.min(1, shape * (0.45 + 0.55 * (x < 0.25 ? beat : 0.6 + 0.4 * Math.sin(t * 5 + i))));
    });
    const wave = Array.from(
      { length: 128 },
      (_, i) =>
        0.55 * beat * Math.sin(i * 0.19 + t * 40) + 0.2 * Math.sin(i * 0.9 + t * 13),
    );
    emit({ level: 0.35 + 0.5 * beat, peak: 0.4 + 0.5 * beat, bands, wave });
  }, 33);
  return () => clearInterval(timer);
}

const builtinFonts: Record<string, { weight: number; url: string }[]> = {
  Manrope: [
    { weight: 400, url: manrope400 },
    { weight: 500, url: manrope500 },
    { weight: 600, url: manrope600 },
  ],
  "DM Sans": [
    { weight: 400, url: dmSans400 },
    { weight: 500, url: dmSans500 },
  ],
};
const fontFiles = new Map<string, Promise<ArrayBuffer>>();
/**
 * Code widgets can't load the app's font files, so the host sends the bytes
 * of the widget's chosen font. Returns null for system fonts like Consolas.
 */
export async function fontFaces(family: string) {
  // A font picked right after importing it may still be loading.
  await fontLoads.get(family);
  if (fontBytes.has(family))
    return { family, faces: [{ weight: 400, data: fontBytes.get(family)!.slice(0) }] };
  const files = builtinFonts[family];
  if (!files) return null;
  const faces = await Promise.all(
    files.map(async (f) => {
      if (!fontFiles.has(f.url))
        fontFiles.set(
          f.url,
          fetch(f.url)
            .then((r) => r.arrayBuffer())
            .catch((e) => {
              fontFiles.delete(f.url);
              throw e;
            }),
        );
      return { weight: f.weight, data: (await fontFiles.get(f.url)!).slice(0) };
    }),
  );
  return { family, faces };
}

export interface UpdateStatus {
  state: "idle" | "checking" | "current" | "downloading" | "ready" | "available" | "error";
  current: string;
  version: string | null;
  notes: string | null;
  /** False for the standalone Still.exe, which can't update itself. */
  installed: boolean;
  error: string | null;
  checkedAt: number | null;
}
let updates: UpdateStatus | null = null;
const updateListeners = new Set<() => void>();
let updatesReady: Promise<void> | undefined;
function watchUpdates() {
  if (updatesReady || !native) return;
  updatesReady = (async () => {
    await listen<UpdateStatus>("update-status", (e) => {
      updates = e.payload;
      updateListeners.forEach((fn) => fn());
    });
    updates = await invoke<UpdateStatus>("update_status");
    updateListeners.forEach((fn) => fn());
  })().catch(reportError);
}
export function useUpdates() {
  const [, render] = useState(0);
  useEffect(() => {
    const cb = () => render((n) => n + 1);
    updateListeners.add(cb);
    watchUpdates();
    return () => {
      updateListeners.delete(cb);
    };
  }, []);
  return updates;
}
export const checkForUpdates = () => command<UpdateStatus>("check_for_updates");
export const installUpdate = () => command("install_update");
export const openReleases = () => command("open_releases");
