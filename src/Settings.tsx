import { useEffect, useRef, useState } from "react";
import { Upload, Trash2, RotateCcw } from "lucide-react";
import { ToggleRow } from "./components";
import {
  command,
  checkForUpdates,
  defaultCatalogUrl,
  devCatalogUrl,
  installUpdate,
  openReleases,
  useUpdates,
  importFont,
  native,
  removeFont,
  reportError,
  saveSettings,
  useEngine,
} from "./engine";
import { defaultSettings, shortcutFromEvent } from "./model";
export const shortcutLabels: Record<string, string> = {
  widgets: "My widgets",
  market: "Market",
  settings: "Settings",
  toggleWidgets: "Show / hide all widgets",
  nextWidget: "Next widget",
  previousWidget: "Previous widget",
  widgetMenu: "Widget context menu",
};
export function SettingsPage() {
  const { config } = useEngine();
  const [recording, setRecording] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="settings-page">
      <header className="page-heading">
        <h1>Settings</h1>
      </header>
      <div className="settings-grid">
        <section className="settings-group">
          <h2>General</h2>
          <ToggleRow
            label="Keep widgets running when the editor closes"
            checked={config.settings.closeToTray}
            onChange={() =>
              void saveSettings({
                ...config.settings,
                closeToTray: !config.settings.closeToTray,
              })
            }
          />
          <div className="settings-actions">
            <button
              className="secondary-button"
              onClick={() => void command("reset_positions")}
            >
              Bring widgets into view
            </button>
            <button
              className="secondary-button"
              onClick={() => void command("quit")}
            >
              Quit Still
            </button>
          </div>
        </section>
        <UpdateSettings />
        <CatalogSettings />
        <AudioSettings />
        <section className="settings-group shortcuts-group">
          <div className="group-heading">
            <div>
              <h2>Keyboard shortcuts</h2>
              <p>
                Click a shortcut, then press a new combination. Backspace clears
                it.
              </p>
            </div>
            <button
              className="icon-button"
              aria-label="Reset shortcuts"
              title="Reset shortcuts"
              onClick={() =>
                void saveSettings({
                  ...config.settings,
                  shortcuts: { ...defaultSettings.shortcuts },
                })
              }
            >
              <RotateCcw size={15} />
            </button>
          </div>
          <div className="shortcut-scope">
            Shortcuts work while a Still window is focused.
          </div>
          {Object.entries(shortcutLabels).map(([key, label]) => (
            <label className="shortcut-setting" key={key}>
              <span>{label}</span>
              <input
                aria-label={`${label} shortcut`}
                readOnly
                data-shortcut-recorder
                value={
                  recording === key
                    ? "Press keys…"
                    : config.settings.shortcuts[key] || "Unassigned"
                }
                onFocus={() => setRecording(key)}
                onBlur={() => setRecording(null)}
                onKeyDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.key === "Escape") {
                    setRecording(null);
                    e.currentTarget.blur();
                    return;
                  }
                  const binding =
                    e.key === "Backspace" ? "" : shortcutFromEvent(e);
                  if (binding && !binding.includes("+")) return;
                  if (["Alt+F4", "Ctrl+Alt+Delete"].includes(binding)) {
                    reportError("That combination is reserved by Windows.");
                    return;
                  }
                  if (!binding && e.key !== "Backspace") return;
                  void saveSettings({
                    ...config.settings,
                    shortcuts: { ...config.settings.shortcuts, [key]: binding },
                  });
                  setRecording(null);
                  e.currentTarget.blur();
                }}
              />
            </label>
          ))}
        </section>
        <section className="settings-group fonts-group">
          <div className="group-heading">
            <div>
              <h2>Imported fonts</h2>
              <p>TTF, OTF, WOFF or WOFF2, up to 8 MB.</p>
            </div>
            <button
              className="secondary-button"
              onClick={() => file.current?.click()}
            >
              <Upload size={14} />
              Import font
            </button>
          </div>
          <input
            className="file-input"
            type="file"
            ref={file}
            accept=".ttf,.otf,.woff,.woff2"
            aria-label="Settings font file"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) {
                try {
                  await importFont(f);
                } catch (error) {
                  reportError(error);
                }
              }
              e.target.value = "";
            }}
          />
          {config.fonts.length ? (
            config.fonts.map((font) => {
              const count = Object.values(config.widgets).filter(
                (w) => w.appearance.font === font.family,
              ).length;
              return (
                <div className="font-row" key={font.id}>
                  <div>
                    <span style={{ fontFamily: font.family }}>{font.name}</span>
                    <small>
                      {count
                        ? `Used by ${count} widget${count === 1 ? "" : "s"}`
                        : "Not in use"}
                    </small>
                  </div>
                  <button
                    className="icon-button"
                    aria-label={`Remove ${font.name}`}
                    title={
                      count
                        ? "Change the font on its widgets first"
                        : "Remove font"
                    }
                    disabled={count > 0}
                    onClick={() => void removeFont(font.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              );
            })
          ) : (
            <p className="empty-fonts">No imported fonts.</p>
          )}
        </section>
        <section className="settings-group about-group">
          <h2>About Still</h2>
          <p>A desktop widget manager.</p>
          <span className="about-version">Version {__APP_VERSION__}</span>
        </section>
      </div>
    </div>
  );
}

function CatalogSettings() {
  const { config } = useEngine();
  const saved = config.settings.catalogUrl;
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft(saved), [saved]);
  const value = draft.trim();
  const invalid =
    !!value &&
    !/^https:\/\/\S+$/.test(value) &&
    !/^http:\/\/(localhost|127\.0\.0\.1)[:/]\S*$/.test(value);
  return (
    <section className="settings-group catalog-group">
      <h2>Widget catalog</h2>
      <p>
        Market lists widgets from the Still catalog on GitHub. To use a
        different catalog, paste the address of its index.json here.
      </p>
      <form
        className="catalog-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!invalid)
            void saveSettings({ ...config.settings, catalogUrl: value });
        }}
      >
        <input
          aria-label="Catalog address"
          placeholder={defaultCatalogUrl}
          value={draft}
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
          aria-invalid={invalid}
        />
        <button
          className="secondary-button"
          type="submit"
          disabled={invalid || value === saved}
        >
          Save
        </button>
      </form>
      {invalid ? (
        <p className="field-help error">The address must start with https://</p>
      ) : !saved && devCatalogUrl ? (
        <p className="field-help">
          Development build: Market reads the local registry folder until an
          address is saved.
        </p>
      ) : saved ? (
        <button
          className="text-button"
          onClick={() => void saveSettings({ ...config.settings, catalogUrl: "" })}
        >
          Use the Still catalog again
        </button>
      ) : null}
    </section>
  );
}

function AudioSettings() {
  const { config } = useEngine();
  const [devices, setDevices] = useState<string[] | null>(null);
  const load = () => {
    setDevices(null);
    void command<string[]>("list_audio_outputs").then((list) => setDevices(list ?? []));
  };
  useEffect(load, []);
  const selected = config.settings.audioOutput || "default";
  const missing = selected !== "default" && devices && !devices.includes(selected);
  return (
    <section className="settings-group audio-group">
      <div className="group-heading">
        <div>
          <h2>Audio capture</h2>
          <p>
            Music widgets react to the sound playing on this device. If one
            stays still, pick the output your music actually plays through.
          </p>
        </div>
        <button
          className="icon-button"
          aria-label="Refresh device list"
          title="Refresh device list"
          disabled={!native || devices === null}
          onClick={load}
        >
          <RotateCcw size={15} />
        </button>
      </div>
      <label className="select-field audio-device">
        <span>Playback device</span>
        <select
          value={selected}
          disabled={devices === null && native}
          onChange={(e) =>
            void saveSettings({ ...config.settings, audioOutput: e.target.value })
          }
        >
          <option value="default">Windows default</option>
          {devices?.map((device) => (
            <option key={device} value={device}>
              {device}
            </option>
          ))}
          {missing && <option value={selected}>{selected} (not connected)</option>}
        </select>
      </label>
      {missing && (
        <p className="field-help">
          That device isn't connected right now, so Still listens to the Windows
          default until it's back.
        </p>
      )}
      {!native && (
        <p className="field-help">The browser preview can't list devices.</p>
      )}
    </section>
  );
}

function since(ms: number) {
  const minutes = Math.round((Date.now() - ms) / 60000);
  return minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`;
}

function UpdateSettings() {
  const { config } = useEngine();
  const status = useUpdates();
  const busy = status?.state === "checking" || status?.state === "downloading";
  const line = !native
    ? "Updates are handled by the desktop app."
    : !status
      ? ""
      : status.state === "checking"
        ? "Checking for updates…"
        : status.state === "downloading"
          ? `Downloading Still ${status.version}…`
          : status.state === "ready"
            ? `Still ${status.version} is downloaded and installs when you restart.`
            : status.state === "available"
              ? status.installed
                ? `Still ${status.version} is available.`
                : `Still ${status.version} is out. This copy runs without installing, so it can't update itself; get the installer to have updates install automatically.`
              : status.state === "error"
                ? (status.error ?? "The update check failed.")
                : status.state === "current"
                  ? `You're up to date${status.checkedAt ? ` (checked ${since(status.checkedAt)})` : ""}.`
                  : "";
  return (
    <section className="settings-group updates-group">
      <h2>Updates</h2>
      <p>
        Version {__APP_VERSION__}. {line}
      </p>
      <ToggleRow
        label="Install updates automatically"
        detail="Still checks every hour, downloads new versions in the background and installs them when it starts."
        checked={config.settings.autoUpdate}
        onChange={() =>
          void saveSettings({ ...config.settings, autoUpdate: !config.settings.autoUpdate })
        }
      />
      <div className="settings-actions">
        {status?.state === "ready" ? (
          <button className="primary-button" onClick={() => void installUpdate()}>
            Restart to update
          </button>
        ) : status?.state === "available" && !status.installed ? (
          <button className="primary-button" onClick={() => void openReleases()}>
            Download Still {status.version}
          </button>
        ) : (
          <button
            className="secondary-button"
            disabled={!native || busy}
            onClick={() => void checkForUpdates()}
          >
            {status?.state === "available" ? "Download and install" : "Check now"}
          </button>
        )}
      </div>
    </section>
  );
}
