import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Clock3,
  Code2,
  Cpu,
  Download,
  Eye,
  EyeOff,
  Grid2X2,
  LayoutTemplate,
  Maximize2,
  Minus,
  MoreHorizontal,
  Move,
  Package,
  Plus,
  Search,
  Settings2,
  Store,
  Trash2,
  X,
} from "lucide-react";
import {
  clearError,
  command,
  flushSettings,
  initialize,
  installWidget,
  native,
  patchWidget,
  subscribeAudio,
  installUpdate,
  openReleases,
  reportError,
  useUpdates,
  uninstallWidget,
  useEngine,
} from "./engine";
import {
  defaultAppearance,
  packageFromWidget,
  shortcutFromEvent,
  type WidgetConfig,
  type WidgetPackage,
} from "./model";
import { ContextMenu, Dialog, Landscape, Mark, Toggle } from "./components";
import { ScaledPreview } from "./widgets";
import { Inspector } from "./Inspector";
import { SettingsPage } from "./Settings";
import { MarketPage } from "./Market";
import { SetupsPage } from "./Setups";
import { starterPackage } from "./code";
// The code editor is only loaded when someone opens it.
const CodeStudio = lazy(() => import("./CodeStudio"));

type Page = "widgets" | "setups" | "market" | "settings";
function WidgetIcon({ kind }: { kind: string }) {
  return kind === "clock" ? (
    <Clock3 size={17} />
  ) : kind === "system" ? (
    <Cpu size={17} />
  ) : kind === "code" ? (
    <Code2 size={17} />
  ) : (
    <Package size={17} />
  );
}
export function Hub() {
  const { config, metrics, error, pending, changeVersion } = useEngine();
  const [page, setPage] = useState<Page>("widgets");
  const [selected, setSelected] = useState<string | null>(null);
  const [studio, setStudio] = useState(false);
  const [query, setQuery] = useState("");
  const [light, setLight] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [dialog, setDialog] = useState<"reset" | "remove" | null>(null);
  const [saved, setSaved] = useState(false);
  const [notice, setNotice] = useState("");

  const widgets = Object.values(config.widgets);
  const widget = selected ? config.widgets[selected] : undefined;
  // The audio tip watches the music widget open in the editor.
  const audioWidget =
    page === "widgets" && widget?.kind === "code" && widget.code.permissions.includes("audio")
      ? widget.id
      : null;
  const active = widgets.filter((w) => w.enabled).length;
  const closeMenu = useCallback(() => setMenu(null), []);
  function navigate(p: Page) {
    setPage(p);
    setSelected(null);
    setStudio(false);
    setQuery("");
    closeMenu();
  }
  function edit(id: string) {
    setPage("widgets");
    setSelected(id);
    setStudio(false);
    closeMenu();
  }
  useEffect(() => {
    void initialize().then(() => command("finish_startup"));
    if (!native) return;
    const u = listen<string>("select-widget", (e) => {
      setPage("widgets");
      setSelected(e.payload);
    });
    return () => {
      void u.then((fn) => fn());
    };
  }, []);
  useEffect(() => {
    if (!changeVersion) return;
    setSaved(false);
    if (pending) return;
    const t = setTimeout(() => {
      void flushSettings()
        .then(() => setSaved(true))
        .catch(reportError);
    }, 2200);
    return () => clearTimeout(t);
  }, [changeVersion, pending]);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 1800);
    return () => clearTimeout(t);
  }, [saved]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 3000);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input,textarea,select,dialog"))
        return;
      if (e.key === "Escape") {
        closeMenu();
        return;
      }
      const binding = shortcutFromEvent(e);
      if (!binding) return;
      const action = Object.entries(config.settings.shortcuts).find(
        ([, v]) => v && v.toLowerCase() === binding.toLowerCase(),
      )?.[0];
      if (!action) return;
      e.preventDefault();
      if (["widgets", "market", "settings"].includes(action)) {
        navigate(action as Page);
      } else if (action === "toggleWidgets") {
        widgets.forEach(
          (w) => void patchWidget(w.id, { enabled: active === 0 }),
        );
      } else if (action === "nextWidget" || action === "previousWidget") {
        if (!widgets.length) return;
        const i = widgets.findIndex((w) => w.id === selected);
        edit(
          widgets[
            (i +
              (action === "nextWidget" ? 1 : widgets.length - 1) +
              widgets.length) %
              widgets.length
          ].id,
        );
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [config.settings.shortcuts, widgets, active, selected, closeMenu]);
  async function windowAction(action: "minimize" | "toggleMaximize") {
    if (native) {
      try {
        await getCurrentWindow()[action]();
      } catch (e) {
        reportError(e);
      }
    }
  }
  async function install(pkg: WidgetPackage, source: string) {
    const id = await installWidget(pkg, source);
    if (id) {
      edit(id);
      setNotice(`${pkg.name} installed`);
    }
  }
  async function createWidget() {
    const id = await installWidget(starterPackage, "");
    if (id) {
      edit(id);
      setStudio(true);
    }
  }
  function exportWidget(w: WidgetConfig) {
    const blob = new Blob([JSON.stringify(packageFromWidget(w), null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${w.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.still.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice(
      w.appearance.font.startsWith("font-")
        ? "Export started · custom fonts must be imported separately"
        : "Export started",
    );
  }
  const visible = widgets.filter((w) =>
    w.name.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <div className="manager hub">
      <header className="titlebar" data-tauri-drag-region>
        <div className="brand" data-tauri-drag-region>
          <Mark />
          <span data-tauri-drag-region>
            still<span className="brand-dot">.</span>
          </span>
        </div>

        <div className="window-controls">
          <button
            aria-label="Minimize"
            onClick={() => void windowAction("minimize")}
          >
            <Minus size={15} />
          </button>
          <button
            aria-label="Maximize"
            onClick={() => void windowAction("toggleMaximize")}
          >
            <Maximize2 size={12} />
          </button>
          <button
            aria-label="Close editor"
            className="close-window"
            onClick={() => void command("close_manager")}
          >
            <X size={16} />
          </button>
        </div>
      </header>
      <div className="app-body">
        <aside className="sidebar hub-sidebar">
          <nav className="hub-nav" aria-label="Main navigation">
            {(
              [
                { id: "widgets", label: "My widgets", icon: Grid2X2 },
                { id: "setups", label: "Setups", icon: LayoutTemplate },
                { id: "market", label: "Market", icon: Store },
                { id: "settings", label: "Settings", icon: Settings2 },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                aria-current={page === id ? "page" : undefined}
                onClick={() => navigate(id)}
              >
                <Icon size={17} />
                <span>{label}</span>
                {id === "widgets" && <small>{widgets.length}</small>}
              </button>
            ))}
          </nav>
          {page === "widgets" && widget && (
            <div className="installed-nav">
              <div className="section-caption">INSTALLED</div>
              {widgets.map((w) => (
                <button
                  key={w.id}
                  className={w.id === selected ? "selected" : ""}
                  onClick={() => edit(w.id)}
                >
                  <WidgetIcon kind={w.kind} />
                  <span>{w.name}</span>
                  <i className={`status-dot ${w.enabled ? "active" : ""}`} />
                </button>
              ))}
              <button className="add-nav" onClick={() => navigate("market")}>
                <Plus size={16} />
                Add widget
              </button>
            </div>
          )}
          <div className="desktop-controls">
            <button
              className="sidebar-action"
              onClick={() =>
                widgets.forEach(
                  (w) => void patchWidget(w.id, { enabled: active === 0 }),
                )
              }
            >
              {active ? <EyeOff size={16} /> : <Eye size={16} />}
              <span>{active ? "Hide all widgets" : "Show all widgets"}</span>
            </button>
            <button
              className="sidebar-action"
              onClick={() => void command("reset_positions")}
            >
              <Move size={16} />
              <span>Bring widgets into view</span>
            </button>
          </div>
        </aside>
        <main className="workspace hub-workspace">
          {page === "widgets" && widget && studio && widget.kind === "code" ? (
            <Suspense fallback={<div className="studio-loading">Loading the code editor…</div>}>
              <CodeStudio key={widget.id} widget={widget} close={() => setStudio(false)} />
            </Suspense>
          ) : page === "widgets" && widget ? (
            <>
              <div className="workspace-toolbar">
                <div className="breadcrumb">
                  <button
                    className="back-button"
                    onClick={() => setSelected(null)}
                  >
                    <ArrowLeft size={15} />
                    My widgets
                  </button>
                  <ChevronRight size={12} />
                  <strong>{widget.name}</strong>
                </div>
                <div className="desktop-toggle">
                  <span>{widget.enabled ? "On desktop" : "Hidden"}</span>
                  <Toggle
                    label="Show on desktop"
                    checked={widget.enabled}
                    onChange={() =>
                      void patchWidget(widget.id, { enabled: !widget.enabled })
                    }
                  />
                </div>
              </div>
              <div className="editor-bound">
                <div className="workspace-content">
                  <section
                    className="preview-column"
                    aria-labelledby="preview-title"
                  >
                    <div className="preview-heading">
                      <div>
                        <h2 id="preview-title">Live preview</h2>
                        <p>
                          {native
                            ? "Changes appear on your desktop instantly."
                            : "Browser preview. Desktop windows need the app."}
                        </p>
                      </div>
                      <div
                        className="surface-switch"
                        role="group"
                        aria-label="Preview background"
                      >
                        <button
                          className={!light ? "chosen" : ""}
                          aria-label="Dusk background"
                          aria-pressed={!light}
                          onClick={() => setLight(false)}
                        >
                          <span className="surface-dot dusk" />
                        </button>
                        <button
                          className={light ? "chosen" : ""}
                          aria-label="Daylight background"
                          aria-pressed={light}
                          onClick={() => setLight(true)}
                        >
                          <span className="surface-dot daylight" />
                        </button>
                      </div>
                    </div>
                    <div className={`preview-stage ${light ? "light" : ""}`}>
                      <Landscape light={light} />
                      <ScaledPreview
                        className="stage-preview selected-widget"
                        widget={widget}
                        metrics={metrics}
                        tabIndex={0}
                        aria-label="Preview widget. Right-click for options."
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setMenu({
                            x: Math.min(e.clientX, innerWidth - 240),
                            y: Math.min(e.clientY, innerHeight - 212),
                          });
                        }}
                      />
                      <div className="widget-size">
                        {Math.round(widget.width)} × {Math.round(widget.height)}
                        <span>px</span>
                      </div>
                    </div>
                    <div className="editor-widget-info">
                      <div>
                        <WidgetIcon kind={widget.kind} />
                        <h3>{widget.name}</h3>
                      </div>
                      <div className="editor-actions">
                        <button
                          className="text-button"
                          onClick={() => exportWidget(widget)}
                        >
                          <Download size={14} />
                          Export
                        </button>
                        <button
                          className="text-button"
                          onClick={() => setDialog("remove")}
                        >
                          <Trash2 size={14} />
                          Remove
                        </button>
                        <button
                          className="icon-button"
                          aria-label="Widget actions"
                          onClick={(e) => {
                            const r = e.currentTarget.getBoundingClientRect();
                            setMenu({
                              x: Math.min(r.left, innerWidth - 240),
                              y: Math.min(r.bottom, innerHeight - 212),
                            });
                          }}
                        >
                          <MoreHorizontal size={18} />
                        </button>
                      </div>
                    </div>
                    <p className="editor-hint">
                      Drag a desktop widget to move it. Drag an edge to resize.
                    </p>
                  </section>
                  <Inspector
                    widget={widget}
                    reset={() => setDialog("reset")}
                    editCode={() => setStudio(true)}
                  />
                </div>
              </div>
            </>
          ) : page === "widgets" ? (
            <div className="library-page">
              <header className="page-heading">
                <div>
                  <h1>My widgets</h1>
                  <span>
                    {widgets.length} installed · {active} on desktop
                  </span>
                </div>
                <div className="page-actions">
                  <button
                    className="secondary-button"
                    disabled={pending > 0}
                    onClick={() => void createWidget()}
                  >
                    <Code2 size={15} />
                    New widget
                  </button>
                  <button
                    className="primary-button"
                    onClick={() => navigate("market")}
                  >
                    <Plus size={15} />
                    Add widgets
                  </button>
                </div>
              </header>
              <div className="library-tools">
                <label className="search-field">
                  <Search size={15} />
                  <input
                    aria-label="Search installed widgets"
                    placeholder="Search widgets"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              </div>
              <div className="widget-grid">
                {visible.map((w) => (
                  <article className="library-card" key={w.id}>
                    <button
                      className="library-preview"
                      aria-label={`Edit ${w.name}`}
                      onClick={() => edit(w.id)}
                    >
                      <ScaledPreview widget={w} metrics={metrics} />
                    </button>
                    <div className="library-card-info">
                      <button onClick={() => edit(w.id)}>
                        <h2>{w.name}</h2>
                        <span>{w.enabled ? "On desktop" : "Hidden"}</span>
                      </button>
                      <Toggle
                        label={`Show ${w.name}`}
                        checked={w.enabled}
                        onChange={() =>
                          void patchWidget(w.id, { enabled: !w.enabled })
                        }
                      />
                    </div>
                  </article>
                ))}
              </div>
              {!visible.length && (
                <div className="empty-library">
                  <Package size={30} />
                  <h2>
                    {widgets.length
                      ? "No matching widgets"
                      : "No widgets installed"}
                  </h2>
                  <button
                    className="secondary-button"
                    onClick={() =>
                      widgets.length ? setQuery("") : navigate("market")
                    }
                  >
                    {widgets.length ? "Clear search" : "Open Market"}
                  </button>
                </div>
              )}
            </div>
          ) : page === "setups" ? (
            <SetupsPage notify={setNotice} />
          ) : page === "market" ? (
            <MarketPage
              install={install}
              openSettings={() => navigate("settings")}
            />
          ) : (
            <SettingsPage />
          )}
          <footer className="workspace-footer">
            <div>
              <span className={`status-dot ${active ? "active" : ""}`} />
              {active} on desktop
            </div>
            <span>v{__APP_VERSION__}</span>
          </footer>
        </main>
      </div>
      {audioWidget && (
        <AudioTip key={audioWidget} openSettings={() => navigate("settings")} />
      )}
      <UpdateBanner />
      <AnimatePresence>
        {(notice || saved) && (
          <motion.div
            key="save-status"
            className="toast"
            role="status"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            <Check size={14} />
            {notice || "Changes saved"}
          </motion.div>
        )}
      </AnimatePresence>
      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button aria-label="Dismiss error" onClick={clearError}>
            <X size={16} />
          </button>
        </div>
      )}
      {menu && widget && (
        <ContextMenu
          {...menu}
          widget={widget}
          patch={(p) => void patchWidget(widget.id, p)}
          edit={() => edit(widget.id)}
          close={closeMenu}
        />
      )}
      {dialog && widget && (
        <Dialog
          title={
            dialog === "reset" ? "Reset appearance?" : `Remove ${widget.name}?`
          }
          close={() => setDialog(null)}
        >
          <p>
            {dialog === "reset"
              ? "Restore the default appearance for this widget. Content settings stay as they are."
              : "This removes the widget from your library and desktop. You can install it again from Market."}
          </p>
          <div className="dialog-actions">
            <button
              className="secondary-button"
              onClick={() => setDialog(null)}
            >
              Cancel
            </button>
            <button
              className="primary-button"
              onClick={() => {
                if (dialog === "reset")
                  void patchWidget(widget.id, {
                    appearance: { ...defaultAppearance },
                  });
                else {
                  void uninstallWidget(widget.id);
                  setSelected(null);
                }
                setDialog(null);
              }}
            >
              {dialog === "reset" ? "Reset appearance" : "Remove widget"}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

const hideTipKey = "still-hide-audio-tip";
/** Widgets whose tip was closed this session. */
const closedTips = new Set<string>();
/**
 * Suggests checking the audio device when a music widget has heard nothing
 * for a while, which usually means Still is listening to the wrong output.
 */
function AudioTip({ openSettings }: { openSettings: () => void }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let hidden = false;
    try {
      hidden = localStorage.getItem(hideTipKey) === "true";
    } catch {
      // Storage can be unavailable; the tip just shows.
    }
    if (!native || hidden || closedTips.has("session")) return;
    let heard = false;
    const timer = window.setTimeout(() => !heard && setVisible(true), 12000);
    const unsubscribe = subscribeAudio((frame) => {
      if (frame.peak > 0.02 || frame.bands.some((band) => band > 0.08)) {
        heard = true;
        window.clearTimeout(timer);
        setVisible(false);
      }
    });
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, []);
  const close = (forever: boolean) => {
    setVisible(false);
    closedTips.add("session");
    if (forever)
      try {
        localStorage.setItem(hideTipKey, "true");
      } catch {
        // Not remembered, but closed for this session.
      }
  };
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          className="audio-tip"
          role="status"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 8 }}
        >
          <div className="audio-tip-message">
            <strong>Not hearing anything?</strong>
            <span>Still might be listening to a different output than your music.</span>
          </div>
          <button
            className="secondary-button"
            onClick={() => {
              close(false);
              openSettings();
            }}
          >
            Choose device
          </button>
          <button className="text-button" onClick={() => close(true)}>
            Don't show again
          </button>
          <button
            className="icon-button"
            aria-label="Close tip"
            onClick={() => close(false)}
          >
            <X size={15} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Shown once a new version is downloaded, or for the standalone exe once one is out. */
function UpdateBanner() {
  const status = useUpdates();
  const [hidden, setHidden] = useState<string | null>(null);
  const show =
    status?.version &&
    hidden !== status.version &&
    (status.state === "ready" || (status.state === "available" && !status.installed));
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          className="update-banner"
          role="status"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
        >
          <span>
            {status.state === "ready"
              ? `Still ${status.version} is ready. It installs the next time Still starts.`
              : `Still ${status.version} is out.`}
          </span>
          <button
            className="primary-button"
            onClick={() => void (status.state === "ready" ? installUpdate() : openReleases())}
          >
            {status.state === "ready" ? "Restart now" : "Download"}
          </button>
          <button
            className="icon-button"
            aria-label="Hide update notice"
            onClick={() => setHidden(status.version)}
          >
            <X size={15} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
