import type { WidgetCode, WidgetPackage } from "./model";

/**
 * Code widgets run in a sandboxed frame. In the app the document is served
 * from the stillcode:// protocol with its own Content-Security-Policy; the
 * browser preview uses srcdoc instead.
 */
export const CODE_ORIGIN = "http://stillcode.localhost";
const CSP =
  "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; " +
  "img-src data: blob:; font-src data: blob:; media-src data: blob:; connect-src 'none'; " +
  "frame-src 'none'; form-action 'none'; base-uri 'none'";

/** Runs inside the frame. Keep it small and dependency-free. */
const BOOTSTRAP = `(() => {
  // The app's webview injects its own objects into every frame. They can't reach
  // the app from this sandbox, but remove them before widget code runs anyway.
  for (const key of Object.getOwnPropertyNames(window)) {
    if (!key.startsWith("__TAURI")) continue;
    const value = window[key];
    try { delete window[key]; } catch (e) {}
    // Some are defined as permanent; empty those instead.
    if (value && typeof value === "object")
      for (const k of Object.getOwnPropertyNames(value)) try { delete value[k]; } catch (e) {}
  }
  try {
    if (window.chrome && window.chrome.webview)
      Object.defineProperty(window.chrome, "webview", { value: undefined });
  } catch (e) {}
  const OFFSET = __OFFSET__;
  const listeners = {};
  const send = (msg) => parent.postMessage(Object.assign({ still: 1 }, msg), "*");
  const lineOf = (error) => {
    const m = /:(\\d+):\\d+\\)?\\s*$/m.exec((error && error.stack) || "");
    return m ? Number(m[1]) - OFFSET : null;
  };
  const fail = (error, line) =>
    send({ type: "error", message: String((error && error.message) || error), line: line ?? lineOf(error) });
  let started = false, ready = false, main = null;
  // Apps report the position now and then; work out where the song is now.
  let media = null;
  const mediaNow = () => {
    if (!media) return null;
    const m = Object.assign({}, media);
    if (m.playing) {
      m.position += Math.max(0, Date.now() - m.updatedAt) / 1000;
      if (m.duration > 0) m.position = Math.min(m.position, m.duration);
    }
    return m;
  };
  const still = {
    theme: {}, values: {}, metrics: null, audio: null,
    get media() { return mediaNow(); },
    set media(m) { media = m; },
    player: {},
    size: { width: innerWidth, height: innerHeight },
    on(type, fn) {
      (listeners[type] = listeners[type] || new Set()).add(fn);
      return () => listeners[type].delete(fn);
    },
    __start(fn) { main = fn; run(); },
  };
  const control = (action, position) => send({ type: "control", action, position });
  still.player = {
    toggle: () => control("toggle"),
    play: () => control("play"),
    pause: () => control("pause"),
    next: () => control("next"),
    previous: () => control("previous"),
    seek: (seconds) => control("seek", Number(seconds)),
  };
  const emit = (type, data) => {
    if (listeners[type]) for (const fn of listeners[type]) { try { fn(data); } catch (e) { fail(e); } }
  };
  function run() {
    if (!ready || !main || started) return;
    started = true;
    Promise.resolve().then(main).catch((e) => fail(e));
  }
  function applyTheme(t) {
    const s = document.documentElement.style;
    s.setProperty("--accent", t.accent);
    s.setProperty("--text", t.text);
    s.setProperty("--background", t.background);
    s.setProperty("--muted", t.muted);
    s.setProperty("--font", JSON.stringify(t.font));
    s.setProperty("--weight", t.weight);
    s.setProperty("--scale", t.scale);
  }
  addEventListener("message", (e) => {
    if (e.source !== parent || !e.data || e.data.still !== 1) return;
    const { type, data } = e.data;
    if (type === "init") {
      Object.assign(still, data);
      applyTheme(data.theme);
      ready = true;
      run();
    } else if (type === "font") {
      for (const face of data.faces)
        new FontFace(data.family, face.data, { weight: String(face.weight) })
          .load().then((f) => document.fonts.add(f)).catch(() => {});
    } else if (type === "click") {
      // Clicks on a draggable widget arrive from the app as coordinates.
      const target = document.elementFromPoint(data.x, data.y) || document.body;
      target.dispatchEvent(new MouseEvent("click", {
        bubbles: true, cancelable: true, view: window, clientX: data.x, clientY: data.y,
      }));
    } else if (type === "media") {
      media = data;
      emit("media", mediaNow());
    } else if (type in { theme: 1, values: 1, metrics: 1, audio: 1 }) {
      still[type] = data;
      if (type === "theme") applyTheme(data);
      emit(type, data);
    }
  });
  setInterval(() => {
    if (media && media.playing && listeners.media && listeners.media.size) emit("media", mediaNow());
  }, 1000);
  addEventListener("contextmenu", (e) => {
    e.preventDefault();
    send({ type: "menu", x: e.clientX, y: e.clientY });
  });
  addEventListener("resize", () => {
    still.size = { width: innerWidth, height: innerHeight };
    emit("resize", still.size);
  });
  addEventListener("error", (e) => fail(e.error || e.message, e.lineno ? e.lineno - OFFSET : null));
  addEventListener("unhandledrejection", (e) => fail(e.reason));
  window.still = still;
  send({ type: "ready" });
})();`;

export function buildCodeDocument(code: Pick<WidgetCode, "html" | "css" | "js">) {
  const css = code.css.replace(/<\/style/gi, "<\\/style");
  const js = code.js.replace(/<\/script/gi, "<\\/script");
  const head =
    `<!doctype html><html><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="${CSP}">` +
    `<meta name="color-scheme" content="dark">` +
    `<style>:root{color-scheme:dark}html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}` +
    `body{color:var(--text,#eef1e6);font-family:var(--font),system-ui,sans-serif;font-weight:var(--weight,400)}</style>\n` +
    // The runtime goes first so no widget script runs before it.
    `<script>${BOOTSTRAP}</script>\n` +
    `<style>\n${css}\n</style></head><body>\n${code.html}\n`;
  const beforeUser = `${head}<script>still.__start(async function () {\n`;
  // Errors are reported relative to the first line of the widget's own JavaScript.
  const offset = beforeUser.split("\n").length - 1;
  return `${beforeUser.replace("__OFFSET__", String(offset))}${js}\n});</script></body></html>`;
}

export const codeReference = [
  ["still.values", "Your settings from the Fields tab, by key."],
  ['still.on("values", fn)', "Runs when a setting changes."],
  ['still.on("audio", fn)', "About 30 times a second while sound plays: { level, peak, bands[48], wave[128] }. Needs Audio."],
  ['still.on("media", fn)', "What's playing in Spotify, a browser or another player: { title, artist, album, app, playing, position, duration, art }, or null. Runs when it changes and every second while playing. still.media has the latest. Needs Now playing."],
  ["still.player", "toggle(), play(), pause(), next(), previous() and seek(seconds) for the app that's playing. Check still.media.canNext, canPrevious, canSeek and canPlayPause first. Needs Playback control."],
  ["Clicks", "Click handlers work while the widget can be dragged; a click is a press that doesn't move. Hover, scrolling and dragging inside need Lock position (Behavior)."],
  ['still.on("metrics", fn)', "Every second: { cpu, cores, usedMemory, totalMemory, disks, netDown, netUp, uptime }. Needs System metrics."],
  ['still.on("theme", fn)', "Runs when the Appearance colors or font change."],
  ['still.on("resize", fn)', "Runs when the widget is resized. still.size has { width, height }."],
  ["var(--accent) var(--text) var(--muted)", "CSS variables from Appearance. Also --background, --font and --scale."],
  ["Font settings", "A font setting's value is a font name. Use it with el.style.fontFamily = still.values.yourKey."],
] as const;

export const starterPackage: WidgetPackage = {
  format: "still-widget",
  version: 1,
  kind: "code",
  name: "My widget",
  author: "",
  description: "",
  width: 320,
  height: 140,
  appearance: { padding: 20 },
  code: {
    html: `<div class="wrap">
  <div class="label"></div>
  <div class="meter"><span></span></div>
</div>`,
    css: `.wrap {
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 12px;
}
.label {
  font-size: 22px;
}
.meter {
  height: 6px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--text) 15%, transparent);
  overflow: hidden;
}
.meter span {
  display: block;
  height: 100%;
  width: 0;
  background: var(--accent);
}`,
    js: `// still.values holds the settings from the Fields tab.
const label = document.querySelector(".label");
const bar = document.querySelector(".meter span");

function render() {
  label.textContent = still.values.text;
}
still.on("values", render);
render();

// Needs Audio (below the preview). Play some music to see it move.
still.on("audio", ({ level }) => {
  bar.style.width = Math.round(level * 100) + "%";
});
`,
    fields: [{ key: "text", label: "Text", type: "text", default: "Hello" }],
    permissions: ["audio"],
  },
};
