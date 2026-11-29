import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { basicSetup } from "codemirror";
import { EditorView, keymap } from "@codemirror/view";
import { EditorState, Prec } from "@codemirror/state";
import { indentWithTab } from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { json } from "@codemirror/lang-json";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import { Dialog, Landscape, ToggleRow } from "./components";
import { native, patchWidget, useEngine } from "./engine";
import { codeReference } from "./code";
import {
  builtinFontFamilies,
  codeLimitBytes,
  type CodeField,
  type CodePermission,
  type WidgetCode,
  type WidgetConfig,
} from "./model";
import { ScaledPreview, type CodeError } from "./widgets";

type Tab = "html" | "css" | "js" | "fields";
const tabs: { id: Tab; label: string }[] = [
  { id: "html", label: "HTML" },
  { id: "css", label: "CSS" },
  { id: "js", label: "JavaScript" },
  { id: "fields", label: "Fields" },
];

const theme = [
  EditorView.theme(
    {
      "&": { height: "100%", backgroundColor: "#151915", color: "#dde5d3", fontSize: "12.5px" },
      ".cm-scroller": { fontFamily: "Consolas, 'Cascadia Mono', monospace", lineHeight: "1.6" },
      ".cm-content": { caretColor: "#c9dbb3", padding: "12px 0" },
      ".cm-gutters": { backgroundColor: "#151915", color: "#5d6956", border: "none" },
      ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "#1d221c" },
      ".cm-cursor": { borderLeftColor: "#c9dbb3" },
      "&.cm-focused": { outline: "none" },
      "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
        backgroundColor: "#3a4a30 !important",
      },
      ".cm-tooltip": { backgroundColor: "#242c20", border: "1px solid #4a5a3e", color: "#dce5d2" },
      ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "#3a4a30", color: "#eef4e6" },
      ".cm-panels": { backgroundColor: "#1d221c", color: "#dde5d3" },
      ".cm-matchingBracket": { backgroundColor: "#34412c", outline: "none" },
      ".cm-foldPlaceholder": { backgroundColor: "#2a3326", border: "none", color: "#aab8a0" },
    },
    { dark: true },
  ),
  syntaxHighlighting(
    HighlightStyle.define([
      { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.definitionKeyword, t.operatorKeyword, t.modifier, t.self], color: "#d9a99e" },
      { tag: [t.string, t.special(t.string), t.regexp], color: "#b9cf9f" },
      { tag: [t.number, t.bool, t.null, t.atom], color: "#dcc99f" },
      { tag: [t.comment, t.lineComment, t.blockComment], color: "#6f7c66", fontStyle: "italic" },
      { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "#a9c4d4" },
      { tag: [t.tagName, t.angleBracket], color: "#d9a99e" },
      { tag: t.attributeName, color: "#dcc99f" },
      { tag: [t.propertyName, t.definition(t.propertyName)], color: "#c9d6bc" },
      { tag: [t.className, t.typeName, t.labelName], color: "#a9c4d4" },
      { tag: [t.operator, t.punctuation, t.separator], color: "#9aa592" },
      { tag: t.unit, color: "#dcc99f" },
    ]),
  ),
];
const languages = { html, css, js: () => javascript(), fields: json };

function Editor({
  language,
  value,
  onChange,
  onSave,
}: {
  language: Tab;
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const handlers = useRef({ onChange, onSave });
  handlers.current = { onChange, onSave };
  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          Prec.high(
            keymap.of([
              indentWithTab,
              {
                key: "Mod-s",
                preventDefault: true,
                run: () => {
                  handlers.current.onSave();
                  return true;
                },
              },
            ]),
          ),
          basicSetup,
          languages[language](),
          theme,
          EditorView.contentAttributes.of({ "aria-label": `${language.toUpperCase()} code` }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) handlers.current.onChange(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = v;
    v.focus();
    return () => v.destroy();
    // The editor is recreated per language; value updates are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value)
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);
  return <div className="code-editor" ref={host} />;
}

/** Checks the Fields tab the same way the engine will, so problems show while typing. */
function parseFields(text: string): { fields: CodeField[] } | { error: string } {
  let data: unknown;
  try {
    data = JSON.parse(text || "[]");
  } catch (e) {
    return { error: `Fields aren't valid JSON: ${(e as Error).message}` };
  }
  if (!Array.isArray(data)) return { error: "Fields must be a list: [ { ... }, { ... } ]" };
  if (data.length > 24) return { error: "Up to 24 fields." };
  const keys = new Set<string>();
  for (const [i, f] of (data as CodeField[]).entries()) {
    const at = `Field ${i + 1}`;
    if (!f || typeof f !== "object") return { error: `${at} must be an object.` };
    if (!/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(f.key ?? ""))
      return { error: `${at}: "key" must start with a letter and use letters, numbers or _.` };
    if (keys.has(f.key)) return { error: `${at}: the key "${f.key}" is used twice.` };
    keys.add(f.key);
    if (typeof f.label !== "string" || !f.label.trim())
      return { error: `${at}: add a "label".` };
    const ok =
      (f.type === "number" && typeof f.default === "number") ||
      (f.type === "toggle" && typeof f.default === "boolean") ||
      (f.type === "color" && /^#[0-9a-f]{6}$/i.test(String(f.default))) ||
      (f.type === "text" && typeof f.default === "string") ||
      (f.type === "select" && Array.isArray(f.options) && f.options.includes(f.default as string)) ||
      (f.type === "font" && builtinFontFamilies.includes(String(f.default)));
    if (!ok)
      return {
        error:
          f.type === "font"
            ? `${at}: a font's "default" is ${builtinFontFamilies.join(", ")}. People can pick their own fonts in the widget's settings.`
            : `${at}: "type" is number, toggle, color, text, select or font, and "default" must match it.`,
      };
  }
  return { fields: data as CodeField[] };
}

function useDebounced<T>(value: T, ms: number) {
  const [current, setCurrent] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setCurrent(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return current;
}

export default function CodeStudio({
  widget,
  close,
}: {
  widget: WidgetConfig;
  close: () => void;
}) {
  const { metrics } = useEngine();
  const initial = () => ({
    html: widget.code.html,
    css: widget.code.css,
    js: widget.code.js,
    fields: JSON.stringify(widget.code.fields, null, 2),
    permissions: widget.code.permissions,
  });
  const [draft, setDraft] = useState(initial);
  const [tab, setTab] = useState<Tab>("js");
  const [error, setError] = useState<CodeError | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const parsed = parseFields(draft.fields);
  const code: WidgetCode = {
    html: draft.html,
    css: draft.css,
    js: draft.js,
    fields: "fields" in parsed ? parsed.fields : widget.code.fields,
    permissions: draft.permissions,
  };
  const size = new Blob([code.html, code.css, code.js]).size;
  const problem =
    "error" in parsed
      ? parsed.error
      : size > codeLimitBytes
        ? "The code is larger than 128 KB."
        : !code.html.trim() && !code.js.trim()
          ? "Add some HTML or JavaScript."
          : null;
  const dirty = JSON.stringify(code) !== JSON.stringify(widget.code);
  const previewCode = useDebounced(code, 450);
  const previewWidget = useMemo(
    () => ({ ...widget, code: previewCode }),
    // previewCode is a fresh object on every edit; compare by content.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [widget, JSON.stringify(previewCode)],
  );
  function save() {
    if (problem || !dirty) return;
    const keys = new Set(code.fields.map((f) => f.key));
    void patchWidget(widget.id, {
      code,
      values: Object.fromEntries(Object.entries(widget.values).filter(([k]) => keys.has(k))),
    });
  }
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveRef.current();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  const togglePermission = (p: CodePermission) =>
    setDraft((d) => ({
      ...d,
      permissions: d.permissions.includes(p)
        ? d.permissions.filter((x) => x !== p)
        : [...d.permissions, p],
    }));
  return (
    <div className="studio">
      <div className="studio-toolbar">
        <button
          className="back-button"
          onClick={() => (dirty ? setConfirmClose(true) : close())}
        >
          <ArrowLeft size={15} />
          {widget.name}
        </button>
        <div className="studio-tabs" role="tablist" aria-label="Code file">
          {tabs.map((x) => (
            <button
              key={x.id}
              role="tab"
              aria-selected={tab === x.id}
              onClick={() => setTab(x.id)}
            >
              {x.label}
            </button>
          ))}
        </div>
        <span className="studio-status" role="status">
          {problem ?? (dirty ? "Unsaved changes" : "Saved")}
        </span>
        <button
          className="secondary-button"
          disabled={!dirty}
          onClick={() => setDraft(initial())}
        >
          Revert
        </button>
        <button
          className="primary-button"
          disabled={!dirty || !!problem}
          onClick={save}
          title="Ctrl+S"
        >
          Save
        </button>
      </div>
      <div className="studio-body">
        <div className="studio-editor">
          <Editor
            key={tab}
            language={tab}
            value={draft[tab]}
            onChange={(value) => setDraft((d) => ({ ...d, [tab]: value }))}
            onSave={() => saveRef.current()}
          />
        </div>
        <aside className="studio-side" aria-label="Preview and settings">
          <div className="studio-preview">
            <Landscape />
            <ScaledPreview
              className="stage-preview selected-widget"
              widget={previewWidget}
              metrics={metrics}
              onCodeError={setError}
            />
          </div>
          <p className={`studio-error ${error ? "has-error" : ""}`} role="log">
            {error
              ? `${error.line ? `JavaScript line ${error.line}: ` : ""}${error.message}`
              : "No errors."}
          </p>
          <section className="studio-section">
            <h3>Access</h3>
            <ToggleRow
              label="Audio"
              detail="Levels, frequency bands and the waveform of whatever is playing."
              checked={draft.permissions.includes("audio")}
              onChange={() => togglePermission("audio")}
            />
            <ToggleRow
              label="System metrics"
              detail="CPU, memory, disks, network and uptime."
              checked={draft.permissions.includes("metrics")}
              onChange={() => togglePermission("metrics")}
            />
            <ToggleRow
              label="Now playing"
              detail="The song, artist, album art and progress from Spotify, browsers and other players."
              checked={draft.permissions.includes("media")}
              onChange={() => togglePermission("media")}
            />
            <ToggleRow
              label="Playback control"
              detail="Play, pause, skip and seek in that player. Clicks reach your widget even while it can be dragged."
              checked={draft.permissions.includes("playback")}
              onChange={() => togglePermission("playback")}
            />
            <p className="field-help">
              Code widgets can't use the network, open files or control the app.
              {!native && " The browser preview plays a sample beat and song instead of real ones."}
            </p>
          </section>
          <details className="studio-section reference">
            <summary>API reference</summary>
            <dl>
              {codeReference.map(([name, text]) => (
                <div key={name}>
                  <dt>
                    <code>{name}</code>
                  </dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
            <p className="field-help">
              Fields example:{" "}
              <code>
                {'{ "key": "bars", "label": "Bars", "type": "number", "default": 32, "min": 8, "max": 64 }'}
              </code>
            </p>
          </details>
        </aside>
      </div>
      {confirmClose && (
        <Dialog title="Discard changes?" close={() => setConfirmClose(false)}>
          <p>Your code changes haven't been saved.</p>
          <div className="dialog-actions">
            <button className="secondary-button" onClick={() => setConfirmClose(false)}>
              Keep editing
            </button>
            <button className="primary-button" onClick={close}>
              Discard changes
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
