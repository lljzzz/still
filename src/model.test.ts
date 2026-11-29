import { describe, expect, it } from "vitest";
import {
  applyPatch,
  clockParts,
  defaults,
  formatMemory,
  migrateConfig,
  shortcutFromEvent,
  makeWidget,
  catalog,
  checkPackage,
  checkSetupFile,
  fontsUsed,
  renameFonts,
  formatDate,
  packageFromWidget,
  readMetric,
  type Config,
  type Metrics,
} from "./model";
describe("widget contract", () => {
  it("migrates older appearance fields while preserving user choices", () => {
    const old = structuredClone(defaults) as unknown as {
      schemaVersion: number;
      widgets: Record<string, any>;
    };
    old.schemaVersion = 1;
    old.widgets.clock.appearance = {
      accent: "#123456",
      opacity: 0,
      radius: 12,
      font: "Consolas",
      scale: 1.2,
      animations: false,
      blur: false,
    };
    const next = migrateConfig(old as unknown as Config);
    expect(next.schemaVersion).toBe(3);
    expect(next.widgets.clock.appearance).toMatchObject({
      accent: "#123456",
      opacity: 0,
      borderWidth: 0,
      textColor: "#eef1e6",
    });
    expect(next.settings.shortcuts.market).toBe("Ctrl+2");
  });
  it("preserves an intentionally empty library", () => {
    expect(migrateConfig({ ...defaults, widgets: {} }).widgets).toEqual({});
  });
  it("patches arbitrary instances independently", () => {
    const config = {
      ...defaults,
      widgets: {
        ...defaults.widgets,
        "clock-123": makeWidget(catalog[0], "clock-123"),
      },
    };
    const next = applyPatch(config, "clock-123", { showSeconds: false });
    expect(next.widgets["clock-123"].showSeconds).toBe(false);
    expect(next.widgets.clock.showSeconds).toBe(true);
  });
  it("normalizes shortcut capture and ignores modifier-only input", () => {
    const event = {
      key: "m",
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
      metaKey: false,
    };
    expect(shortcutFromEvent(event)).toBe("Ctrl+M");
    expect(shortcutFromEvent({ ...event, key: "Shift" })).toBe("");
    expect(
      shortcutFromEvent({
        ...event,
        key: "F10",
        ctrlKey: false,
        shiftKey: true,
      }),
    ).toBe("Shift+F10");
  });
  it("patches one appearance field without losing behavior or the other widget", () => {
    const next = applyPatch(defaults, "clock", { appearance: { opacity: 0 } });
    expect(next.widgets.clock.appearance.opacity).toBe(0);
    expect(next.widgets.clock.appearance.font).toBe("Manrope");
    expect(next.widgets.clock.enabled).toBe(true);
    expect(next.widgets.system).toBe(defaults.widgets.system);
    expect(defaults.widgets.clock.appearance.opacity).toBe(0.68);
  });
  it("keeps click-through recoverable independently of visibility", () => {
    const next = applyPatch(
      applyPatch(defaults, "clock", { clickThrough: true, enabled: false }),
      "clock",
      { clickThrough: false },
    );
    expect(next.widgets.clock.clickThrough).toBe(false);
    expect(next.widgets.clock.enabled).toBe(false);
  });
  it("formats midnight and noon correctly", () => {
    expect(clockParts(new Date(2026, 0, 1, 0, 4, 9), false)).toEqual({
      time: "12:04",
      seconds: "09",
      period: "AM",
    });
    expect(clockParts(new Date(2026, 0, 1, 12, 4, 9), false).period).toBe("PM");
    expect(clockParts(new Date(2026, 0, 1, 0, 4, 9), true).time).toBe("00:04");
  });
  it("converts byte metrics to GiB consistently", () => {
    expect(formatMemory(8 * 1024 ** 3)).toBe("8.0");
  });
  it("turns the old blur flag into Windows acrylic and keeps it off otherwise", () => {
    const old = structuredClone(defaults) as unknown as {
      widgets: Record<string, { appearance: Record<string, unknown> }>;
    };
    old.widgets.clock.appearance = { ...old.widgets.clock.appearance, blur: true };
    delete old.widgets.clock.appearance.blurMode;
    old.widgets.system.appearance = { ...old.widgets.system.appearance, blur: false };
    delete old.widgets.system.appearance.blurMode;
    const next = migrateConfig(old as unknown as Config);
    expect(next.widgets.clock.appearance.blurMode).toBe("acrylic");
    expect(next.widgets.clock.appearance.blur).toBe(16);
    expect(next.widgets.system.appearance.blurMode).toBe("off");
  });
  it("applies package options and size, and round-trips through export", () => {
    const w = makeWidget(
      {
        format: "still-widget",
        version: 1,
        name: "Rings",
        author: "A",
        description: "",
        kind: "system",
        width: 90,
        height: 2000,
        options: { metrics: ["cpu", "disk"], meterStyle: "rings" },
      },
      "system-1",
      "catalog:rings",
    );
    expect(w.meterStyle).toBe("rings");
    expect(w.metrics).toEqual(["cpu", "disk"]);
    expect([w.width, w.height]).toEqual([120, 1200]);
    expect(w.source).toBe("catalog:rings");
    const pkg = packageFromWidget(w);
    expect(checkPackage(pkg)).toBeNull();
    expect(makeWidget(pkg, "copy").meterStyle).toBe("rings");
  });
  it("rejects packages with unknown options or executable blocks", () => {
    const base = {
      format: "still-widget",
      version: 1,
      name: "X",
      author: "",
      description: "",
    };
    expect(checkPackage({ ...base, kind: "clock", options: { x: 1 } })).toMatch(
      /Unsupported package option/,
    );
    expect(
      checkPackage({ ...base, kind: "custom", blocks: [{ type: "script" }] }),
    ).toMatch(/unsupported block/);
    expect(checkPackage({ ...base, kind: "custom" })).toMatch(/at least one/);
  });
  it("reads metrics with sensible labels and fallbacks", () => {
    const m: Metrics = {
      cpu: 12.4,
      cores: [10, 80],
      usedMemory: 8 * 1024 ** 3,
      totalMemory: 16 * 1024 ** 3,
      usedSwap: 0,
      totalSwap: 0,
      disks: [
        { mount: "D:\\", name: "Data", used: 1e11, total: 4e11 },
        { mount: "C:\\", name: "", used: 3e11, total: 6e11 },
      ],
      netDown: 1536,
      netUp: 0,
      uptime: 90061,
    };
    expect(readMetric("cpu", m).value).toBe("12%");
    expect(readMetric("cores", m).value).toBe("80%");
    expect(readMetric("memory", m).detail).toBe("8.0 / 16.0 GB");
    expect(readMetric("swap", m).value).toBe("Off");
    expect(readMetric("disk", m).label).toBe("C:");
    expect(readMetric("disk", m, "D:\\").value).toBe("25%");
    expect(readMetric("network", m).value).toBe("↓ 1.5 KB/s");
    expect(readMetric("uptime", m).value).toBe("1d 1h");
    expect(readMetric("cpu", null).value).toBe("—");
  });
  it("formats dates in each supported style", () => {
    const d = new Date(2026, 10, 7);
    expect(formatDate(d, "long")).toBe("November 7, 2026");
    expect(formatDate(d, "short")).toBe("Nov 7");
    expect(formatDate(d, "iso")).toBe("2026-11-07");
  });
  it("can drop the leading zero on hours", () => {
    expect(clockParts(new Date(2026, 0, 1, 9, 5), true, false).time).toBe("9:05");
  });
});

describe("setups", () => {
  const codeWidget = (font: string, pick: string) => {
    const w = makeWidget(
      {
        format: "still-widget",
        version: 1,
        kind: "code",
        name: "Day",
        author: "",
        description: "",
        appearance: { font },
        code: {
          html: "<b></b>",
          css: "",
          js: "",
          fields: [{ key: "dayFont", label: "Day font", type: "font", default: "Manrope" }],
          permissions: [],
        },
      },
      "code-1",
    );
    return { ...w, values: { dayFont: pick } };
  };
  it("finds the imported fonts widgets use, in appearance and font settings", () => {
    const widgets = [codeWidget("font-a", "font-b"), codeWidget("Manrope", "font-a")];
    expect(fontsUsed(widgets).sort()).toEqual(["font-a", "font-b"]);
  });
  it("swaps font names when a setup's fonts are installed under new names", () => {
    const [w] = renameFonts([codeWidget("font-a", "font-b")], new Map([["font-a", "font-x"], ["font-b", "font-y"]]));
    expect(w.appearance.font).toBe("font-x");
    expect(w.values.dayFont).toBe("font-y");
  });
  it("checks setup files", () => {
    const file = { format: "still-setup", version: 1, name: "Evening", widgets: [codeWidget("Manrope", "Manrope")], fonts: [] };
    expect(checkSetupFile(file)).toBeNull();
    expect(checkSetupFile({ ...file, format: "still-widget" })).toMatch(/setup file/);
    expect(checkSetupFile({ ...file, widgets: [] })).toMatch(/1 to 64/);
    expect(checkSetupFile({ ...file, name: " " })).toMatch(/name/);
    expect(checkSetupFile({ ...file, fonts: [{ family: "font-a" }] })).toMatch(/fonts/);
  });
});
