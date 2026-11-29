// Generates the configuration and package JSON schemas.
// Run with `npm run schema` after changing src/model.ts or src-tauri/src/model.rs.
import fs from "node:fs";

const root = new URL("../", import.meta.url);
const str = (maxLength = 80) => ({ type: "string", maxLength });
const num = (minimum, maximum) => ({ type: "number", minimum, maximum });
const bool = { type: "boolean" };
const color = { type: "string", pattern: "^#[0-9a-fA-F]{6}$" };
const id = { type: "string", pattern: "^[A-Za-z0-9-]{1,64}$" };
const metrics = ["cpu", "cores", "memory", "swap", "disk", "network", "uptime"];

const appearance = {
  type: "object",
  additionalProperties: false,
  properties: {
    accent: color,
    background: color,
    textColor: color,
    opacity: num(0, 1),
    blur: { ...num(0, 40), description: "Wallpaper blur strength in px." },
    blurMode: { enum: ["off", "wallpaper", "acrylic"] },
    radius: num(0, 48),
    font: { type: "string", pattern: "^(Manrope|DM Sans|Consolas|font-[A-Za-z0-9-]+)$" },
    scale: num(0.5, 2),
    animations: bool,
    borderWidth: num(0, 4),
    borderColor: color,
    borderOpacity: num(0, 1),
    align: { enum: ["left", "center", "right"] },
    fontWeight: { type: "integer", minimum: 100, maximum: 900 },
    padding: num(0, 64),
    mutedOpacity: num(0.2, 1),
    textShadow: bool,
    markers: bool,
  },
};
const block = {
  type: "object",
  additionalProperties: false,
  required: ["type"],
  properties: {
    type: {
      enum: ["text", "time", "date", "cpu", "memory", "swap", "disk", "network", "uptime"],
    },
    text: str(500),
    size: { ...num(8, 96), default: 18 },
  },
};
const options = {
  showSeconds: bool,
  hour24: bool,
  showDay: bool,
  showDate: bool,
  secondsBar: bool,
  dateFormat: { enum: ["long", "medium", "short", "numeric", "iso"] },
  leadingZero: bool,
  metrics: { type: "array", minItems: 1, maxItems: 7, uniqueItems: true, items: { enum: metrics } },
  meterStyle: { enum: ["bars", "rings", "graph", "text"] },
  title: str(40),
  showTitle: bool,
  showDetails: bool,
  disk: { ...str(64), description: "Mount point such as C:\\. Empty means the system drive." },
};
const blocks = { type: "array", maxItems: 12, items: { $ref: "#/$defs/block" } };
const fieldKey = { type: "string", pattern: "^[A-Za-z][A-Za-z0-9_]{0,31}$" };
const field = {
  type: "object",
  additionalProperties: false,
  required: ["key", "label", "type", "default"],
  properties: {
    key: fieldKey,
    label: { type: "string", minLength: 1, maxLength: 40 },
    type: { enum: ["number", "color", "toggle", "text", "select", "font"] },
    default: {
      type: ["number", "string", "boolean"],
      description:
        "Must match the type. A select default must be one of its options; a font default is Manrope, DM Sans or Consolas.",
    },
    min: { type: "number" },
    max: { type: "number" },
    step: { type: "number" },
    options: { type: "array", maxItems: 20, items: { type: "string", minLength: 1, maxLength: 40 } },
  },
};
const code = {
  type: "object",
  additionalProperties: false,
  description: "HTML, CSS and JavaScript run in a sandbox without network, file or app access. Up to 128 KB in total.",
  properties: {
    html: { type: "string" },
    css: { type: "string" },
    js: { type: "string" },
    fields: { type: "array", maxItems: 24, items: { $ref: "#/$defs/field" } },
    permissions: { type: "array", uniqueItems: true, items: { enum: ["audio", "metrics", "media", "playback"] } },
  },
};
const metadata = {
  kind: { enum: ["clock", "system", "custom", "code"] },
  name: { ...str(), minLength: 1 },
  author: str(120),
  description: str(1000),
  appearance: { $ref: "#/$defs/appearance" },
  blocks,
};
const customNeedsBlocks = [
  {
    if: { properties: { kind: { const: "custom" } } },
    then: { required: ["blocks"], properties: { blocks: { minItems: 1 } } },
  },
  {
    if: { properties: { kind: { const: "code" } } },
    then: { required: ["code"] },
  },
];
const widget = {
  type: "object",
  additionalProperties: false,
  properties: {
    id,
    ...metadata,
    source: { type: "string", maxLength: 120, pattern: "^[A-Za-z0-9_:.-]*$" },
    enabled: bool,
    clickThrough: bool,
    alwaysOnTop: bool,
    locked: { ...bool, description: "Locked widgets can't be dragged, and code widgets get the mouse." },
    x: num(-20000, 20000),
    y: num(-20000, 20000),
    width: num(120, 1600),
    height: num(60, 1200),
    ...options,
    code: { $ref: "#/$defs/code" },
    values: {
      type: "object",
      maxProperties: 24,
      propertyNames: fieldKey,
      additionalProperties: { type: ["number", "string", "boolean"] },
    },
  },
  allOf: customNeedsBlocks,
};
widget.required = Object.keys(widget.properties);
const actions = ["widgets", "market", "settings", "toggleWidgets", "nextWidget", "previousWidget", "widgetMenu"];
const settings = {
  type: "object",
  additionalProperties: false,
  required: ["closeToTray", "autoUpdate", "shortcuts", "audioOutput", "catalogUrl"],
  properties: {
    closeToTray: bool,
    autoUpdate: { ...bool, description: "Download updates in the background and install them when Still starts." },
    shortcuts: {
      type: "object",
      additionalProperties: false,
      required: actions,
      properties: Object.fromEntries(
        actions.map((k) => [k, { ...str(50), description: "Unique binding including a modifier, or empty to unassign." }]),
      ),
    },
    audioOutput: {
      type: "string",
      minLength: 1,
      maxLength: 200,
      description: 'Playback device music widgets listen to, by its Windows name, or "default".',
    },
    catalogUrl: {
      ...str(300),
      pattern: "^(|https://\\S+|http://(localhost|127\\.0\\.0\\.1)[:/]\\S*)$",
      description: "Address of a catalog index.json. Empty means the official catalog.",
    },
  },
};
const schema = "https://json-schema.org/draft/2020-12/schema";
const config = {
  $schema: schema,
  $id: "https://still.local/schema/widget-v3.json",
  title: "Still configuration v3",
  type: "object",
  additionalProperties: false,
  required: ["schemaVersion", "widgets", "fonts", "settings"],
  properties: {
    schemaVersion: { const: 3 },
    widgets: {
      type: "object",
      maxProperties: 64,
      propertyNames: id,
      additionalProperties: { $ref: "#/$defs/widget" },
      description: "Each key must equal the widget id; checked by the engine.",
    },
    fonts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "family", "name"],
        properties: { id, family: id, name: str(120) },
      },
    },
    settings,
  },
  $defs: { appearance: { ...appearance, required: Object.keys(appearance.properties) }, block, widget, code, field },
};
const pkg = {
  $schema: schema,
  $id: "https://still.local/schema/package-v1.json",
  title: "Still widget package v1",
  description: "A declarative widget. Packages cannot run scripts or load remote content.",
  type: "object",
  additionalProperties: false,
  required: ["format", "version", "kind", "name", "author", "description"],
  properties: {
    format: { const: "still-widget" },
    version: { const: 1 },
    ...metadata,
    options: { type: "object", additionalProperties: false, properties: options },
    width: num(120, 1600),
    height: num(60, 1200),
    tags: { type: "array", maxItems: 6, items: { type: "string", minLength: 1, maxLength: 24 } },
    code: { $ref: "#/$defs/code" },
  },
  allOf: customNeedsBlocks,
  $defs: { appearance, block, code, field },
};
const write = (path, value) =>
  fs.writeFileSync(new URL(path, root), JSON.stringify(value, null, 2) + "\n");
write("schema/widget.schema.json", config);
write("schema/package.schema.json", pkg);
console.log("Wrote schema/widget.schema.json and schema/package.schema.json");
// Keep a local checkout of the catalog (./registry) in step.
if (fs.existsSync(new URL("registry/schema/", root))) {
  write("registry/schema/package.schema.json", pkg);
  console.log("Updated registry/schema/package.schema.json");
}
