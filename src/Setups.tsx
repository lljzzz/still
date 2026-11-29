import { useEffect, useRef, useState } from "react";
import { availableMonitors } from "@tauri-apps/api/window";
import { Download, LayoutTemplate, Pencil, RefreshCw, Save, Trash2, Upload } from "lucide-react";
import {
  applySetup,
  deleteSetup,
  importSetup,
  native,
  renameSetup,
  reportError,
  saveSetup,
  setupFile,
  useEngine,
} from "./engine";
import {
  checkSetupFile,
  codePermissions,
  permissionNames,
  setupLimits,
  type Setup,
  type SetupFile,
  type WidgetConfig,
} from "./model";
import { Dialog, Toggle } from "./components";

type Box = { x: number; y: number; width: number; height: number };

/** The screens, in the same logical pixels widget positions use. */
function useScreens() {
  const [screens, setScreens] = useState<Box[]>([{ x: 0, y: 0, width: 1920, height: 1080 }]);
  useEffect(() => {
    if (!native) return;
    availableMonitors()
      .then((list) => {
        if (list.length)
          setScreens(
            list.map((m) => ({
              x: m.position.x / m.scaleFactor,
              y: m.position.y / m.scaleFactor,
              width: m.size.width / m.scaleFactor,
              height: m.size.height / m.scaleFactor,
            })),
          );
      })
      .catch(() => {});
  }, []);
  return screens;
}

/** A small map of where a setup's widgets sit on the screens. */
function SetupMap({ widgets, screens }: { widgets: WidgetConfig[]; screens: Box[] }) {
  const boxes: Box[] = [...screens, ...widgets];
  const left = Math.min(...boxes.map((b) => b.x));
  const top = Math.min(...boxes.map((b) => b.y));
  const width = Math.max(...boxes.map((b) => b.x + b.width)) - left;
  const height = Math.max(...boxes.map((b) => b.y + b.height)) - top;
  const pad = Math.max(width, height) * 0.03;
  return (
    <svg
      className="setup-map"
      viewBox={`${left - pad} ${top - pad} ${width + pad * 2} ${height + pad * 2}`}
      aria-hidden="true"
    >
      {screens.map((s, i) => (
        <rect key={i} className="setup-screen" x={s.x} y={s.y} width={s.width} height={s.height} rx={width * 0.008} />
      ))}
      {widgets.map((w) => (
        <rect
          key={w.id}
          className={`setup-widget ${w.enabled ? "" : "off"}`}
          x={w.x}
          y={w.y}
          width={w.width}
          height={w.height}
          rx={Math.min(w.width, w.height) * 0.12}
          style={{ color: w.appearance.accent }}
        />
      ))}
    </svg>
  );
}

/** A setup's widgets in a form that ignores IDs and tiny position changes. */
const fingerprint = (widgets: WidgetConfig[]) =>
  widgets
    .map(({ id: _id, x, y, width, height, ...rest }) =>
      JSON.stringify([Math.round(x / 4), Math.round(y / 4), Math.round(width / 4), Math.round(height / 4), rest]),
    )
    .sort()
    .join("\n");

const day = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const fileName = (name: string) =>
  `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "setup"}.still-setup.json`;

type Open =
  | { kind: "save" }
  | { kind: "rename" | "switch" | "update" | "delete"; setup: Setup }
  | { kind: "import"; file: SetupFile };

export function SetupsPage({ notify }: { notify: (text: string) => void }) {
  const { config, pending } = useEngine();
  const screens = useScreens();
  const widgets = Object.values(config.widgets);
  const [open, setOpen] = useState<Open | null>(null);
  const [name, setName] = useState("");
  const [keepCurrent, setKeepCurrent] = useState(true);
  const input = useRef<HTMLInputElement>(null);
  const current = fingerprint(widgets);
  // The setup the desktop matches right now, if any.
  const matching = config.setups.find((s) => fingerprint(s.widgets) === current);
  const close = () => setOpen(null);
  const nameOk = name.trim().length > 0 && name.trim().length <= setupLimits.name;

  async function exportSetup(setup: Setup) {
    try {
      const file = await setupFile(setup);
      const url = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: "application/json" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName(setup.name);
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const fonts = file.fonts.length;
      notify(fonts ? `Export started · includes ${fonts} font${fonts === 1 ? "" : "s"}` : "Export started");
    } catch (e) {
      reportError(e);
    }
  }
  async function readFile(file: File) {
    try {
      if (file.size > setupLimits.fileBytes) throw new Error("That file is too big to be a Still setup.");
      const data = JSON.parse(await file.text());
      const problem = checkSetupFile(data);
      if (problem) throw new Error(problem);
      setOpen({ kind: "import", file: data });
    } catch (e) {
      reportError(e instanceof SyntaxError ? "Choose a Still setup file." : e);
    }
  }
  async function switchTo(setup: Setup) {
    close();
    if (keepCurrent && !matching && widgets.length)
      await saveSetup(`Before ${setup.name}`.slice(0, setupLimits.name));
    await applySetup(setup.id);
    notify(`Switched to ${setup.name}`);
  }

  return (
    <div className="library-page setups-page">
      <header className="page-heading">
        <div>
          <h1>Setups</h1>
          <span>
            {config.setups.length} saved
            {matching ? ` · your desktop matches ${matching.name}` : ""}
          </span>
        </div>
        <div className="page-actions">
          <input
            ref={input}
            type="file"
            className="file-input"
            accept=".json,application/json"
            aria-label="Import setup file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void readFile(file);
              e.target.value = "";
            }}
          />
          <button className="secondary-button" onClick={() => input.current?.click()}>
            <Upload size={15} />
            Import file
          </button>
          <button
            className="primary-button"
            disabled={!widgets.length || pending > 0}
            onClick={() => {
              setName("");
              setOpen({ kind: "save" });
            }}
          >
            <Save size={15} />
            Save current desktop
          </button>
        </div>
      </header>
      <p className="page-intro">
        A setup remembers which widgets are on your desktop, how they look and where they sit.
        Switch between setups, or export one to share your whole desktop as a single file.
      </p>
      {config.setups.length ? (
        <div className="widget-grid setup-grid">
          {config.setups.map((s) => (
            <article className="library-card setup-card" key={s.id}>
              <div className="setup-preview">
                <SetupMap widgets={s.widgets} screens={screens} />
              </div>
              <div className="setup-card-info">
                <div>
                  <h2>{s.name}</h2>
                  <span>
                    {s.widgets.length} widget{s.widgets.length === 1 ? "" : "s"} · saved {day(s.saved)}
                  </span>
                </div>
                {matching?.id === s.id ? (
                  <span className="setup-current">On desktop</span>
                ) : (
                  <button
                    className="primary-button"
                    aria-label={`Switch to ${s.name}`}
                    disabled={pending > 0}
                    onClick={() => {
                      setKeepCurrent(true);
                      setOpen({ kind: "switch", setup: s });
                    }}
                  >
                    Switch
                  </button>
                )}
              </div>
              <div className="setup-actions">
                <button
                  className="text-button"
                  disabled={!widgets.length || matching?.id === s.id}
                  onClick={() => setOpen({ kind: "update", setup: s })}
                >
                  <RefreshCw size={13} />
                  Update
                </button>
                <button
                  className="text-button"
                  onClick={() => {
                    setName(s.name);
                    setOpen({ kind: "rename", setup: s });
                  }}
                >
                  <Pencil size={13} />
                  Rename
                </button>
                <button className="text-button" onClick={() => void exportSetup(s)}>
                  <Download size={13} />
                  Export
                </button>
                <button className="text-button" onClick={() => setOpen({ kind: "delete", setup: s })}>
                  <Trash2 size={13} />
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-library">
          <LayoutTemplate size={30} />
          <h2>No setups yet</h2>
          <p>Arrange your widgets the way you like them, then save them here as a setup.</p>
        </div>
      )}

      {open?.kind === "save" || open?.kind === "rename" ? (
        <Dialog title={open.kind === "save" ? "Save current desktop" : `Rename ${open.setup.name}`} close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!nameOk) return;
              close();
              if (open.kind === "save")
                void saveSetup(name).then(() => notify(`Saved ${name.trim()}`));
              else void renameSetup(open.setup.id, name);
            }}
          >
            <label className="select-field">
              <span>Name</span>
              <input
                className="name-input"
                autoFocus
                aria-label="Setup name"
                value={name}
                maxLength={setupLimits.name}
                placeholder="Evening, Work, Rainy day…"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {open.kind === "save" && (
              <p>
                Saves the {widgets.length} widget{widgets.length === 1 ? "" : "s"} on your desktop
                with their settings and positions.
              </p>
            )}
            <div className="dialog-actions">
              <button type="button" className="secondary-button" onClick={close}>
                Cancel
              </button>
              <button type="submit" className="primary-button" disabled={!nameOk}>
                {open.kind === "save" ? "Save setup" : "Rename"}
              </button>
            </div>
          </form>
        </Dialog>
      ) : null}

      {open?.kind === "switch" && (
        <Dialog title={`Switch to ${open.setup.name}?`} close={close}>
          <p>
            The {widgets.length} widget{widgets.length === 1 ? "" : "s"} on your desktop now
            will be replaced by the {open.setup.widgets.length} in this setup.
          </p>
          {matching ? (
            <p className="field-help">Your current desktop is saved as {matching.name}.</p>
          ) : widgets.length ? (
            <div className="setup-keep">
              <span>Save the current desktop as a setup first</span>
              <Toggle
                label="Save the current desktop as a setup first"
                checked={keepCurrent}
                onChange={() => setKeepCurrent(!keepCurrent)}
              />
            </div>
          ) : null}
          <div className="dialog-actions">
            <button className="secondary-button" onClick={close}>
              Cancel
            </button>
            <button className="primary-button" onClick={() => void switchTo(open.setup)}>
              Switch
            </button>
          </div>
        </Dialog>
      )}

      {open?.kind === "update" && (
        <Dialog title={`Update ${open.setup.name}?`} close={close}>
          <p>
            {open.setup.name} will hold the {widgets.length} widget{widgets.length === 1 ? "" : "s"} on
            your desktop now, with their current settings and positions.
          </p>
          <div className="dialog-actions">
            <button className="secondary-button" onClick={close}>
              Cancel
            </button>
            <button
              className="primary-button"
              onClick={() => {
                close();
                void saveSetup(open.setup.name, open.setup.id).then(() => notify(`Updated ${open.setup.name}`));
              }}
            >
              Update
            </button>
          </div>
        </Dialog>
      )}

      {open?.kind === "delete" && (
        <Dialog title={`Delete ${open.setup.name}?`} close={close}>
          <p>The setup is removed. Widgets on your desktop stay as they are.</p>
          <div className="dialog-actions">
            <button className="secondary-button" onClick={close}>
              Cancel
            </button>
            <button
              className="primary-button"
              onClick={() => {
                close();
                void deleteSetup(open.setup.id);
              }}
            >
              Delete
            </button>
          </div>
        </Dialog>
      )}

      {open?.kind === "import" && (
        <ImportDialog
          file={open.file}
          screens={screens}
          close={close}
          add={async (andSwitch) => {
            close();
            const id = await importSetup(open.file);
            if (!id) return;
            const added: Setup = { id, name: open.file.name, saved: Date.now(), widgets: open.file.widgets };
            if (andSwitch) {
              setKeepCurrent(true);
              setOpen({ kind: "switch", setup: added });
            } else notify(`Added ${open.file.name}`);
          }}
        />
      )}
    </div>
  );
}

function ImportDialog({
  file,
  screens,
  close,
  add,
}: {
  file: SetupFile;
  screens: Box[];
  close: () => void;
  add: (andSwitch: boolean) => void;
}) {
  const code = file.widgets.filter((w) => w.kind === "code");
  const access = codePermissions.filter((p) => code.some((w) => w.code?.permissions?.includes(p)));
  return (
    <Dialog title={`Add ${file.name}?`} close={close} className="package-dialog setup-import">
      <div className="setup-preview">
        <SetupMap widgets={file.widgets} screens={screens} />
      </div>
      <div className="package-summary">
      <dl>
        <div>
          <dt>Widgets</dt>
          <dd>{file.widgets.map((w) => w.name).join(", ")}</dd>
        </div>
        <div>
          <dt>Fonts</dt>
          <dd>
            {file.fonts.length ? file.fonts.map((f) => f.name).join(", ") : "Only fonts that come with Still"}
          </dd>
        </div>
        {code.length > 0 && (
          <div>
            <dt>Access</dt>
            <dd>{access.map((p) => permissionNames[p]).join(", ") || "Nothing extra"}</dd>
          </div>
        )}
      </dl>
      {code.length > 0 && (
        <p className="package-note">
          {code.length === 1 ? "One widget runs its" : `${code.length} widgets run their`} own code
          in a sandbox, without network, file or app access.
        </p>
      )}
      </div>
      <div className="dialog-actions">
        <button className="secondary-button" onClick={() => add(false)}>
          Add to setups
        </button>
        <button className="primary-button" onClick={() => add(true)}>
          Add and switch
        </button>
      </div>
    </Dialog>
  );
}
