import { useRef, useState, useEffect } from "react";
import {
  AlignLeft,
  AlignCenter,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from "lucide-react";
import {
  Range,
  Segmented,
  SelectField,
  Toggle,
  ToggleRow,
} from "./components";
import {
  importFont,
  native,
  patchWidget,
  reportError,
  useEngine,
} from "./engine";
import { Code2 } from "lucide-react";
import {
  blockNames,
  blockTypes,
  fieldValues,
  limits,
  metricIds,
  metricNames,
  type BlockType,
  type CodeField,
  type DateFormat,
  type FieldValue,
  type MetricId,
  type WidgetBlock,
  type WidgetConfig,
  type WidgetPatch,
  builtinFontFamilies,
} from "./model";

export function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <div className="color-field">
      <span>{label}</span>
      <div>
        <input
          type="color"
          aria-label={`${label} picker`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <input
          className="hex-input"
          aria-label={`${label} hex`}
          value={draft.toUpperCase()}
          maxLength={7}
          onChange={(e) => {
            setDraft(e.target.value);
            if (/^#[0-9a-f]{6}$/i.test(e.target.value))
              onChange(e.target.value.toLowerCase());
          }}
          onBlur={() => setDraft(value)}
          spellCheck={false}
        />
      </div>
    </div>
  );
}

const dateFormats: { value: DateFormat; label: string }[] = [
  { value: "long", label: "November 17, 2026" },
  { value: "medium", label: "Nov 17, 2026" },
  { value: "short", label: "Nov 17" },
  { value: "numeric", label: "Numeric (system format)" },
  { value: "iso", label: "2026-11-17" },
];
type Tab = "appearance" | "content" | "behavior";

export function Inspector({
  widget,
  reset,
  editCode,
}: {
  widget: WidgetConfig;
  reset: () => void;
  editCode: () => void;
}) {
  const [tab, setTab] = useState<Tab>("appearance");
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [widget.id, tab]);
  return (
    <aside className="inspector" aria-label="Widget settings">
      <div
        className="inspector-tabs"
        role="tablist"
        aria-label="Settings category"
      >
        {(["appearance", "content", "behavior"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
          >
            {t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>
      <div className="inspector-scroll" ref={scroll}>
        {tab === "appearance" ? (
          <AppearancePanel widget={widget} reset={reset} />
        ) : tab === "content" ? (
          <ContentPanel widget={widget} editCode={editCode} />
        ) : (
          <BehaviorPanel widget={widget} />
        )}
      </div>
    </aside>
  );
}

function AppearancePanel({
  widget,
  reset,
}: {
  widget: WidgetConfig;
  reset: () => void;
}) {
  const patch = (p: WidgetPatch) => void patchWidget(widget.id, p);
  const a = widget.appearance;
  return (
    <div role="tabpanel" aria-label="Appearance">
      <section className="settings-section">
        <h3>Colors</h3>
        <ColorField
          label="Accent"
          value={a.accent}
          onChange={(accent) => patch({ appearance: { accent } })}
        />
        <div className="swatches">
          {["#b8cba2", "#d8c9a6", "#b1c5d2", "#d6aaa0", "#cbc5b9"].map(
            (color) => (
              <button
                key={color}
                style={{ background: color }}
                aria-label={`Accent ${color}`}
                aria-pressed={a.accent === color}
                onClick={() => patch({ appearance: { accent: color } })}
              >
                {a.accent === color && <span className="swatch-check">✓</span>}
              </button>
            ),
          )}
          <label className="custom-color" title="Custom accent color">
            <input
              type="color"
              aria-label="Custom accent color"
              value={a.accent}
              onChange={(e) =>
                patch({ appearance: { accent: e.target.value } })
              }
            />
            <Plus size={14} />
          </label>
        </div>
        <ColorField
          label="Text"
          value={a.textColor}
          onChange={(textColor) => patch({ appearance: { textColor } })}
        />
        <Range
          label="Secondary text"
          min={20}
          max={100}
          value={Math.round(a.mutedOpacity * 100)}
          unit="%"
          onChange={(v) => patch({ appearance: { mutedOpacity: v / 100 } })}
        />
      </section>
      <section className="settings-section">
        <h3>Background</h3>
        <ColorField
          label="Color"
          value={a.background}
          onChange={(background) => patch({ appearance: { background } })}
        />
        <Range
          label="Background opacity"
          min={0}
          max={100}
          value={Math.round(a.opacity * 100)}
          unit="%"
          onChange={(v) => patch({ appearance: { opacity: v / 100 } })}
        />
        <SelectField
          label="Blur"
          value={a.blurMode}
          options={[
            { value: "off", label: "Off" },
            { value: "wallpaper", label: "Wallpaper blur" },
            { value: "acrylic", label: "Windows acrylic" },
          ]}
          onChange={(blurMode) => patch({ appearance: { blurMode } })}
        />
        {a.blurMode === "wallpaper" && (
          <Range
            label="Blur strength"
            min={0}
            max={40}
            value={a.blur}
            unit="px"
            onChange={(blur) => patch({ appearance: { blur } })}
          />
        )}
        {a.blurMode !== "off" && (
          <p className="field-help">
            {a.blurMode === "wallpaper"
              ? "Blurs your wallpaper. Windows behind an always-on-top widget stay sharp."
              : "Blurs everything behind the widget. Windows sets the strength."}
          </p>
        )}
        <Range
          label="Corner radius"
          min={0}
          max={48}
          value={a.radius}
          unit="px"
          onChange={(radius) => patch({ appearance: { radius } })}
        />
        <Range
          label="Padding"
          min={0}
          max={64}
          value={a.padding}
          unit="px"
          onChange={(padding) => patch({ appearance: { padding } })}
        />
      </section>
      <section className="settings-section">
        <h3>Border</h3>
        <Range
          label="Border width"
          min={0}
          max={4}
          step={0.5}
          value={a.borderWidth}
          unit="px"
          onChange={(borderWidth) => patch({ appearance: { borderWidth } })}
        />
        {a.borderWidth > 0 && (
          <>
            <ColorField
              label="Border color"
              value={a.borderColor}
              onChange={(borderColor) => patch({ appearance: { borderColor } })}
            />
            <Range
              label="Border opacity"
              min={0}
              max={100}
              value={Math.round(a.borderOpacity * 100)}
              unit="%"
              onChange={(v) => patch({ appearance: { borderOpacity: v / 100 } })}
            />
          </>
        )}
      </section>
      <section className="settings-section">
        <h3>Text</h3>
        <FontPicker
          label="Font family"
          importLabel="Import font file"
          value={a.font}
          onChange={(font) => patch({ appearance: { font } })}
        />
        <label className="select-field">
          <span>Weight</span>
          <select
            value={a.fontWeight}
            onChange={(e) =>
              patch({ appearance: { fontWeight: Number(e.target.value) } })
            }
          >
            {[300, 400, 500, 600, 700, 800, 900].map((v) => (
              <option value={v} key={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <div className="alignment-control">
          <span>Alignment</span>
          <div>
            {(["left", "center", "right"] as const).map((align, i) => {
              const Icon = [AlignLeft, AlignCenter, AlignRight][i];
              return (
                <button
                  key={align}
                  aria-label={`Align ${align}`}
                  aria-pressed={a.align === align}
                  onClick={() => patch({ appearance: { align } })}
                >
                  <Icon size={15} />
                </button>
              );
            })}
          </div>
        </div>
        <Range
          label="Content scale"
          min={50}
          max={200}
          step={5}
          value={Math.round(a.scale * 100)}
          unit="%"
          onChange={(v) => patch({ appearance: { scale: v / 100 } })}
        />
        <ToggleRow
          label="Text shadow"
          checked={a.textShadow}
          onChange={() => patch({ appearance: { textShadow: !a.textShadow } })}
        />
        <ToggleRow
          label="Accent dots"
          checked={a.markers}
          onChange={() => patch({ appearance: { markers: !a.markers } })}
        />
        <ToggleRow
          label="Smooth animations"
          checked={a.animations}
          onChange={() => patch({ appearance: { animations: !a.animations } })}
        />
      </section>
      <button className="reset-button" onClick={reset}>
        <RotateCcw size={14} />
        Reset appearance
      </button>
    </div>
  );
}

function ContentPanel({
  widget,
  editCode,
}: {
  widget: WidgetConfig;
  editCode: () => void;
}) {
  const { metrics } = useEngine();
  const patch = (p: WidgetPatch) => void patchWidget(widget.id, p);
  const usesDisk =
    (widget.kind === "system" && widget.metrics.includes("disk")) ||
    (widget.kind === "custom" && widget.blocks.some((b) => b.type === "disk"));
  const usesDate =
    widget.kind === "clock"
      ? widget.showDate
      : widget.blocks.some((b) => b.type === "date");
  const diskPicker = usesDisk && (
    <SelectField
      label="Drive"
      value={widget.disk}
      options={[
        { value: "", label: "System drive" },
        ...(metrics?.disks ?? [])
          .filter((d) => d.mount !== widget.disk)
          .map((d) => ({
            value: d.mount,
            label: d.name ? `${d.mount} ${d.name}` : d.mount,
          })),
        ...(widget.disk ? [{ value: widget.disk, label: widget.disk }] : []),
      ]}
      onChange={(disk) => patch({ disk })}
    />
  );
  const dateFormat = usesDate && (
    <SelectField
      label="Date format"
      value={widget.dateFormat}
      options={dateFormats}
      onChange={(dateFormat) => patch({ dateFormat })}
    />
  );
  if (widget.kind === "code") {
    const values = fieldValues(widget);
    const set = (key: string, value: FieldValue) =>
      patch({ values: { ...widget.values, [key]: value } });
    const size = new Blob([widget.code.html, widget.code.css, widget.code.js]).size;
    const access = [
      widget.code.permissions.includes("audio") && "audio",
      widget.code.permissions.includes("metrics") && "system metrics",
      widget.code.permissions.includes("media") && "what's playing",
      widget.code.permissions.includes("playback") && "playback controls",
    ].filter(Boolean);
    return (
      <div role="tabpanel" aria-label="Content">
        <section className="settings-section">
          <h3>Code</h3>
          <p className="field-help code-summary">
            {(size / 1024).toFixed(1)} KB of HTML, CSS and JavaScript.{" "}
            {access.length
              ? `Reads ${access.slice(0, -1).join(", ")}${access.length > 1 ? " and " : ""}${access.at(-1)}.`
              : "Reads no system data."}
          </p>
          <button className="secondary-button edit-code" onClick={editCode}>
            <Code2 size={15} />
            Edit code
          </button>
        </section>
        <section className="settings-section">
          <h3>Settings</h3>
          {widget.code.fields.length ? (
            widget.code.fields.map((f) => (
              <FieldControl key={f.key} field={f} value={values[f.key]} set={set} />
            ))
          ) : (
            <p className="field-help">
              This widget has no settings. Add some in the code editor's Fields tab.
            </p>
          )}
          {widget.code.fields.some((f) => widget.values[f.key] !== undefined) && (
            <button className="text-button" onClick={() => patch({ values: {} })}>
              <RotateCcw size={13} />
              Reset settings
            </button>
          )}
        </section>
      </div>
    );
  }
  return (
    <div role="tabpanel" aria-label="Content">
      {widget.kind === "clock" ? (
        <>
          <section className="settings-section">
            <h3>Time</h3>
            <ToggleRow
              label="24-hour time"
              checked={widget.hour24}
              onChange={() => patch({ hour24: !widget.hour24 })}
            />
            <ToggleRow
              label="Leading zero"
              detail="Show 09:05 instead of 9:05."
              checked={widget.leadingZero}
              onChange={() => patch({ leadingZero: !widget.leadingZero })}
            />
            <ToggleRow
              label="Show seconds"
              checked={widget.showSeconds}
              onChange={() => patch({ showSeconds: !widget.showSeconds })}
            />
            {widget.showSeconds && (
              <ToggleRow
                label="Seconds progress bar"
                checked={widget.secondsBar}
                onChange={() => patch({ secondsBar: !widget.secondsBar })}
              />
            )}
          </section>
          <section className="settings-section">
            <h3>Date</h3>
            <ToggleRow
              label="Show day"
              checked={widget.showDay}
              onChange={() => patch({ showDay: !widget.showDay })}
            />
            <ToggleRow
              label="Show date"
              checked={widget.showDate}
              onChange={() => patch({ showDate: !widget.showDate })}
            />
            {dateFormat}
          </section>
        </>
      ) : widget.kind === "system" ? (
        <>
          <section className="settings-section">
            <h3>Metrics</h3>
            <MetricList widget={widget} patch={patch} />
            {diskPicker}
          </section>
          <section className="settings-section">
            <h3>Display</h3>
            <Segmented
              label="Meter style"
              value={widget.meterStyle}
              options={[
                { value: "bars", label: "Bars" },
                { value: "rings", label: "Rings" },
                { value: "graph", label: "Graph" },
                { value: "text", label: "Text" },
              ]}
              onChange={(meterStyle) => patch({ meterStyle })}
            />
            <ToggleRow
              label="Details"
              detail="Totals and secondary values under each meter."
              checked={widget.showDetails}
              onChange={() => patch({ showDetails: !widget.showDetails })}
            />
            <ToggleRow
              label="Title"
              checked={widget.showTitle}
              onChange={() => patch({ showTitle: !widget.showTitle })}
            />
            {widget.showTitle && (
              <input
                className="name-input title-input"
                aria-label="Title text"
                value={widget.title}
                maxLength={40}
                onChange={(e) => patch({ title: e.target.value })}
              />
            )}
          </section>
        </>
      ) : (
        <section className="settings-section">
          <h3>Blocks</h3>
          <BlockList widget={widget} patch={patch} />
          {dateFormat}
          {diskPicker}
        </section>
      )}
      {!native && widget.kind !== "clock" && (
        <p className="field-help">
          The browser preview shows sample metrics. The app reads your system.
        </p>
      )}
    </div>
  );
}

/** Built-in and imported fonts, with a button to import another. */
function FontPicker({
  label,
  value,
  onChange,
  importLabel,
}: {
  label: string;
  value: string;
  onChange: (family: string) => void;
  importLabel?: string;
}) {
  const { config } = useEngine();
  const input = useRef<HTMLInputElement>(null);
  const known =
    builtinFontFamilies.includes(value) || config.fonts.some((f) => f.family === value);
  return (
    <>
      <label className="select-field">
        <span>{label}</span>
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {builtinFontFamilies.map((f) => (
            <option key={f}>{f}</option>
          ))}
          {config.fonts.map((f) => (
            <option key={f.id} value={f.family}>
              {f.name}
            </option>
          ))}
          {!known && <option value={value}>Removed font</option>}
        </select>
      </label>
      <input
        ref={input}
        type="file"
        className="file-input"
        accept=".ttf,.otf,.woff,.woff2"
        aria-label={importLabel ?? `Import font file for ${label}`}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          try {
            const font = await importFont(file);
            if (font) onChange(font.family);
          } catch (error) {
            reportError(error);
          }
          e.target.value = "";
        }}
      />
      <button className="text-button" onClick={() => input.current?.click()}>
        <Upload size={13} />
        Import font
      </button>
    </>
  );
}

function FieldControl({
  field: f,
  value,
  set,
}: {
  field: CodeField;
  value: FieldValue;
  set: (key: string, value: FieldValue) => void;
}) {
  switch (f.type) {
    case "number": {
      const min = f.min ?? 0;
      const max = f.max ?? Math.max(100, Number(f.default) * 2);
      return (
        <Range
          label={f.label}
          min={min}
          max={max}
          step={f.step ?? (max - min <= 2 ? 0.05 : 1)}
          value={Number(value)}
          unit=""
          onChange={(v) => set(f.key, v)}
        />
      );
    }
    case "color":
      return <ColorField label={f.label} value={String(value)} onChange={(v) => set(f.key, v)} />;
    case "toggle":
      return <ToggleRow label={f.label} checked={!!value} onChange={() => set(f.key, !value)} />;
    case "font":
      return <FontPicker label={f.label} value={String(value)} onChange={(v) => set(f.key, v)} />;
    case "select":
      return (
        <SelectField
          label={f.label}
          value={String(value)}
          options={(f.options ?? []).map((o) => ({ value: o, label: o }))}
          onChange={(v) => set(f.key, v)}
        />
      );
    default:
      return (
        <label className="select-field">
          <span>{f.label}</span>
          <input
            className="name-input"
            value={String(value)}
            maxLength={500}
            onChange={(e) => set(f.key, e.target.value)}
          />
        </label>
      );
  }
}

function MetricList({
  widget,
  patch,
}: {
  widget: WidgetConfig;
  patch: (p: WidgetPatch) => void;
}) {
  const enabled = widget.metrics;
  const ordered = [...enabled, ...metricIds.filter((m) => !enabled.includes(m))];
  const move = (id: MetricId, by: number) => {
    const next = [...enabled];
    const i = next.indexOf(id);
    [next[i], next[i + by]] = [next[i + by], next[i]];
    patch({ metrics: next });
  };
  return (
    <ul className="order-list" aria-label="Metrics">
      {ordered.map((id) => {
        const on = enabled.includes(id);
        const i = enabled.indexOf(id);
        return (
          <li key={id} className={on ? "" : "off"}>
            <span>{metricNames[id]}</span>
            {on && (
              <span className="order-buttons">
                <button
                  className="icon-button"
                  aria-label={`Move ${metricNames[id]} up`}
                  disabled={i === 0}
                  onClick={() => move(id, -1)}
                >
                  <ArrowUp size={13} />
                </button>
                <button
                  className="icon-button"
                  aria-label={`Move ${metricNames[id]} down`}
                  disabled={i === enabled.length - 1}
                  onClick={() => move(id, 1)}
                >
                  <ArrowDown size={13} />
                </button>
              </span>
            )}
            <Toggle
              label={`Show ${metricNames[id]}`}
              checked={on}
              disabled={on && enabled.length === 1}
              onChange={() =>
                patch({
                  metrics: on
                    ? enabled.filter((m) => m !== id)
                    : [...enabled, id],
                })
              }
            />
          </li>
        );
      })}
    </ul>
  );
}

function BlockList({
  widget,
  patch,
}: {
  widget: WidgetConfig;
  patch: (p: WidgetPatch) => void;
}) {
  const blocks = widget.blocks;
  const set = (next: WidgetBlock[]) => patch({ blocks: next });
  const update = (i: number, b: Partial<WidgetBlock>) =>
    set(blocks.map((x, j) => (j === i ? { ...x, ...b } : x)));
  const move = (i: number, by: number) => {
    const next = [...blocks];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    set(next);
  };
  return (
    <>
      <ol className="block-list">
        {blocks.map((block, i) => (
          <li key={i}>
            <div className="block-head">
              <select
                aria-label={`Block ${i + 1} type`}
                value={block.type}
                onChange={(e) => {
                  const type = e.target.value as BlockType;
                  update(i, {
                    type,
                    text: type === "text" ? (block.text ?? "") : undefined,
                  });
                }}
              >
                {blockTypes.map((t) => (
                  <option key={t} value={t}>
                    {blockNames[t]}
                  </option>
                ))}
              </select>
              <span className="order-buttons">
                <button
                  className="icon-button"
                  aria-label={`Move block ${i + 1} up`}
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                >
                  <ArrowUp size={13} />
                </button>
                <button
                  className="icon-button"
                  aria-label={`Move block ${i + 1} down`}
                  disabled={i === blocks.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown size={13} />
                </button>
                <button
                  className="icon-button"
                  aria-label={`Remove block ${i + 1}`}
                  disabled={blocks.length === 1}
                  onClick={() => set(blocks.filter((_, j) => j !== i))}
                >
                  <Trash2 size={13} />
                </button>
              </span>
            </div>
            {block.type === "text" && (
              <textarea
                aria-label={`Block ${i + 1} text`}
                value={block.text ?? ""}
                maxLength={500}
                onChange={(e) => update(i, { text: e.target.value })}
              />
            )}
            <Range
              label="Size"
              min={8}
              max={96}
              value={block.size ?? 18}
              unit="px"
              onChange={(size) => update(i, { size })}
            />
          </li>
        ))}
      </ol>
      <button
        className="text-button"
        disabled={blocks.length >= limits.blocks}
        onClick={() => set([...blocks, { type: "text", text: "", size: 18 }])}
      >
        <Plus size={13} />
        Add block
      </button>
    </>
  );
}

function BehaviorPanel({ widget }: { widget: WidgetConfig }) {
  const patch = (p: WidgetPatch) => void patchWidget(widget.id, p);
  return (
    <div role="tabpanel" aria-label="Behavior">
      <section className="settings-section">
        <h3>Window behavior</h3>
        <ToggleRow
          label="Click-through"
          detail="Pass clicks to the window underneath. Turn it off here or from the tray menu."
          checked={widget.clickThrough}
          onChange={() => patch({ clickThrough: !widget.clickThrough })}
        />
        <ToggleRow
          label="Always on top"
          checked={widget.alwaysOnTop}
          onChange={() => patch({ alwaysOnTop: !widget.alwaysOnTop })}
        />
        <ToggleRow
          label="Lock position"
          detail="Stops dragging and resizing on the desktop. Code widgets then get the mouse too, so you can hover and scroll them."
          checked={widget.locked}
          onChange={() => patch({ locked: !widget.locked })}
        />
      </section>
      <section className="settings-section">
        <h3>Widget name</h3>
        <input
          className="name-input"
          aria-label="Widget name"
          value={widget.name}
          maxLength={80}
          onChange={(e) => {
            if (e.target.value.trim()) patch({ name: e.target.value });
          }}
        />
      </section>
    </div>
  );
}
