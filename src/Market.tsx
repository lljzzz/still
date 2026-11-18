import { useEffect, useMemo, useRef, useState } from "react";
import { Check, RefreshCw, Search, Upload } from "lucide-react";
import {
  catalogAddress,
  devCatalogUrl,
  fetchCatalog,
  reportError,
  useEngine,
  type CatalogEntry,
} from "./engine";
import {
  builtins,
  checkPackage,
  makeWidget,
  type Metrics,
  type WidgetKind,
  type WidgetPackage,
} from "./model";
import { Dialog } from "./components";
import { ScaledPreview } from "./widgets";

type Status =
  | { state: "off" }
  | { state: "loading" }
  | { state: "ready"; entries: CatalogEntry[]; updated?: string; skipped: number }
  | { state: "error"; message: string };

const builtinEntries: CatalogEntry[] = builtins.map((b) => ({
  source: `builtin:${b.id}`,
  package: b.package,
  builtin: true,
}));
const kindNames: Record<WidgetKind, string> = {
  clock: "Clock",
  system: "System",
  custom: "Text",
  code: "Code",
};
/** Keeps the catalog between visits so Market opens instantly. */
let cached: { url: string; status: Status; at: number } | null = null;
const FRESH_MS = 10 * 60 * 1000;

export function MarketPage({
  install,
  openSettings,
}: {
  install: (pkg: WidgetPackage, source: string) => Promise<void>;
  openSettings: () => void;
}) {
  const { config, metrics, pending } = useEngine();
  const url = catalogAddress(config.settings);
  const [status, setStatus] = useState<Status>(() =>
    cached?.url === url ? cached.status : url ? { state: "loading" } : { state: "off" },
  );
  const [reload, setReload] = useState(0);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<WidgetKind | "all">("all");
  const [detail, setDetail] = useState<CatalogEntry | null>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!url) {
      setStatus({ state: "off" });
      return;
    }
    if (!reload && cached?.url === url && Date.now() - cached.at < FRESH_MS) {
      setStatus(cached.status);
      return;
    }
    const controller = new AbortController();
    setStatus({ state: "loading" });
    fetchCatalog(url, controller.signal)
      .then((r): Status => ({
        state: "ready",
        entries: r.entries,
        updated: r.updated,
        skipped: r.skipped,
      }))
      .catch((e: Error): Status => ({
        state: "error",
        message:
          e.name === "TypeError"
            ? "Check your connection or the catalog address."
            : e.message,
      }))
      .then((next) => {
        if (controller.signal.aborted) return;
        if (next.state === "ready") cached = { url, status: next, at: Date.now() };
        setStatus(next);
      });
    return () => controller.abort();
  }, [url, reload]);

  const entries = useMemo(
    () => [
      ...builtinEntries,
      ...(status.state === "ready" ? status.entries : []),
    ],
    [status],
  );
  const installed = useMemo(() => {
    const counts = new Map<string, number>();
    for (const w of Object.values(config.widgets))
      if (w.source) counts.set(w.source, (counts.get(w.source) ?? 0) + 1);
    return counts;
  }, [config.widgets]);
  const q = query.trim().toLowerCase();
  const visible = entries.filter(
    (e) =>
      (kind === "all" || e.package.kind === kind) &&
      (!q ||
        [e.package.name, e.package.author, e.package.description, ...(e.package.tags ?? [])]
          .join(" ")
          .toLowerCase()
          .includes(q)),
  );
  const communityCount = status.state === "ready" ? status.entries.length : 0;
  const summary =
    status.state === "ready"
      ? `${communityCount} community widget${communityCount === 1 ? "" : "s"}${status.updated ? ` · catalog updated ${formatDay(status.updated)}` : ""}`
      : status.state === "loading"
        ? "Loading the community catalog…"
        : "Built-in widgets";

  return (
    <div className="market-page">
      <header className="page-heading">
        <div>
          <h1>Market</h1>
          <span>{summary}</span>
        </div>
        <div className="page-actions">
          {url && (
            <button
              className="icon-button"
              aria-label="Refresh catalog"
              title="Refresh catalog"
              disabled={status.state === "loading"}
              onClick={() => setReload((n) => n + 1)}
            >
              <RefreshCw size={15} />
            </button>
          )}
          <button
            className="secondary-button"
            onClick={() => file.current?.click()}
          >
            <Upload size={15} />
            Import file
          </button>
        </div>
        <input
          ref={file}
          className="file-input"
          type="file"
          accept=".json,.still.json"
          aria-label="Import widget package"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            try {
              if (f.size > 256 * 1024)
                throw new Error("Widget packages must be smaller than 256 KB.");
              let pkg: WidgetPackage;
              try {
                pkg = JSON.parse(await f.text());
              } catch {
                throw new Error("Choose a Still widget package.");
              }
              const problem = checkPackage(pkg);
              if (problem) throw new Error(problem);
              setDetail({ source: "", package: pkg, builtin: false });
            } catch (error) {
              reportError(error);
            }
          }}
        />
      </header>

      {status.state === "off" ? (
        <div className="catalog-notice">
          <p>
            The community catalog isn't connected. Add its address to browse
            widgets other people publish.
          </p>
          <button className="text-button" onClick={openSettings}>
            Add catalog address
          </button>
        </div>
      ) : status.state === "error" ? (
        <div className="catalog-notice error" role="alert">
          <p>Couldn't load the community catalog. {status.message}</p>
          <button className="text-button" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        </div>
      ) : null}

      <div className="market-toolbar">
        <label className="search-field">
          <Search size={15} />
          <input
            aria-label="Search the market"
            placeholder="Search widgets"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="filter-tabs" role="tablist" aria-label="Widget type">
          {(["all", "clock", "system", "custom", "code"] as const).map((k) => (
            <button
              key={k}
              role="tab"
              aria-selected={kind === k}
              onClick={() => setKind(k)}
            >
              {k === "all" ? "All" : kindNames[k]}
            </button>
          ))}
        </div>
      </div>

      <div className="market-grid">
        {visible.map((entry) => (
          <MarketCard
            key={entry.source}
            entry={entry}
            metrics={metrics}
            installed={installed.get(entry.source) ?? 0}
            busy={pending > 0}
            open={() => setDetail(entry)}
            install={() => void install(entry.package, entry.source)}
          />
        ))}
        {status.state === "loading" &&
          [0, 1, 2].map((i) => (
            <div className="market-card placeholder" key={i} aria-hidden="true">
              <div className="market-preview" />
              <div className="market-card-info">
                <span />
                <span />
              </div>
            </div>
          ))}
      </div>
      {!visible.length && status.state !== "loading" && (
        <div className="empty-library">
          <h2>No widgets match your search</h2>
          <button
            className="secondary-button"
            onClick={() => {
              setQuery("");
              setKind("all");
            }}
          >
            Clear filters
          </button>
        </div>
      )}
      {status.state === "ready" && status.skipped > 0 && (
        <p className="field-help">
          {status.skipped} catalog entr{status.skipped === 1 ? "y was" : "ies were"}{" "}
          skipped because they aren't valid widget packages.
        </p>
      )}

      <section className="market-publish">
        <h2>Publish a widget</h2>
        <p>
          Export a widget from its editor, then add the file to
          github.com/lljzzz/still-widgets with a pull request. Once it's merged,
          it shows up here for everyone.
        </p>
        {devCatalogUrl && !config.settings.catalogUrl && (
          <p className="field-help">
            Development build: Market reads the local registry folder.
          </p>
        )}
      </section>

      {detail && (
        <PackageDialog
          entry={detail}
          metrics={metrics}
          installed={installed.get(detail.source) ?? 0}
          close={() => setDetail(null)}
          install={async () => {
            await install(detail.package, detail.source);
            setDetail(null);
          }}
        />
      )}
    </div>
  );
}

function formatDay(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" });
}

function MarketCard({
  entry,
  metrics,
  installed,
  busy,
  open,
  install,
}: {
  entry: CatalogEntry;
  metrics: Metrics | null;
  installed: number;
  busy: boolean;
  open: () => void;
  install: () => void;
}) {
  const p = entry.package;
  const widget = useMemo(() => makeWidget(p, `preview-${entry.source}`), [p, entry.source]);
  return (
    <article className="market-card">
      <button
        className="market-preview"
        aria-label={`Details for ${p.name}`}
        onClick={open}
      >
        <ScaledPreview widget={widget} metrics={metrics} />
      </button>
      <div className="market-card-info">
        <div className="market-card-title">
          <h2>{p.name}</h2>
          <span>{entry.builtin ? "Built in" : p.author || "Unknown author"}</span>
        </div>
        <p>{p.description}</p>
        <div className="market-card-actions">
          {installed > 0 && (
            <span className="installed-note">
              <Check size={13} />
              {installed > 1 ? `${installed} installed` : "Installed"}
            </span>
          )}
          <button
            className={installed ? "secondary-button" : "primary-button"}
            disabled={busy}
            aria-label={`${installed ? "Add another" : "Install"} ${p.name}`}
            onClick={install}
          >
            {installed ? "Add another" : "Install"}
          </button>
        </div>
      </div>
    </article>
  );
}

function PackageDialog({
  entry,
  metrics,
  installed,
  close,
  install,
}: {
  entry: CatalogEntry;
  metrics: Metrics | null;
  installed: number;
  close: () => void;
  install: () => Promise<void>;
}) {
  const p = entry.package;
  const widget = useMemo(() => makeWidget(p, "preview-dialog"), [p]);
  const imported = !entry.source;
  return (
    <Dialog
      title={imported ? "Install widget package" : p.name}
      close={close}
      className="package-dialog"
    >
      <div className="package-preview">
        <ScaledPreview widget={widget} metrics={metrics} />
      </div>
      <div className="package-summary">
        {imported && <h3>{p.name}</h3>}
        <dl>
          <div>
            <dt>Author</dt>
            <dd>{entry.builtin ? "Still (built in)" : p.author || "Unknown"}</dd>
          </div>
          <div>
            <dt>Type</dt>
            <dd>{kindNames[p.kind]}</dd>
          </div>
          <div>
            <dt>Size</dt>
            <dd>
              {Math.round(widget.width)} × {Math.round(widget.height)} px
            </dd>
          </div>
          {entry.updated && (
            <div>
              <dt>Updated</dt>
              <dd>{formatDay(entry.updated)}</dd>
            </div>
          )}
          {p.kind === "code" && (
            <div>
              <dt>Can read</dt>
              <dd>
                {[
                  p.code?.permissions?.includes("audio") && "Audio",
                  p.code?.permissions?.includes("metrics") && "System metrics",
                ]
                  .filter(Boolean)
                  .join(", ") || "Nothing extra"}
              </dd>
            </div>
          )}
        </dl>
        {p.description && <p>{p.description}</p>}
        {p.kind === "code" && (
          <p className="package-note">
            Runs its own code in a sandbox, without network, file or app access.
          </p>
        )}
        {!!p.tags?.length && (
          <p className="package-tags">{p.tags.join(" · ")}</p>
        )}
      </div>
      <div className="dialog-actions">
        <button className="secondary-button" onClick={close}>
          Cancel
        </button>
        <button className="primary-button" onClick={() => void install()}>
          {installed ? "Add another" : "Install widget"}
        </button>
      </div>
    </Dialog>
  );
}
