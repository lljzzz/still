import { describe, expect, it } from "vitest";
import { gestureBounds, snap } from "./geometry";
const origin = { x: -1000, y: 80, width: 360, height: 230 };
it("moves on monitors with negative desktop coordinates", () => {
  expect(gestureBounds(origin, -200, 50)).toEqual({
    ...origin,
    x: -1200,
    y: 130,
  });
});
it("keeps the opposite edges anchored when north-west resizing reaches its minimum", () => {
  const next = gestureBounds(origin, 300, 200, "NorthWest");
  expect(next.width).toBe(120);
  expect(next.height).toBe(60);
  expect(next.x + next.width).toBe(origin.x + origin.width);
  expect(next.y + next.height).toBe(origin.y + origin.height);
});
it("limits large resizes without shifting the top-left corner", () => {
  expect(gestureBounds(origin, 2000, 2000, "SouthEast")).toEqual({
    ...origin,
    width: 1600,
    height: 1200,
  });
});

describe("snapping", () => {
  const other = { id: "b", x: 500, y: 100, width: 300, height: 200 };
  const screen = { x: 0, y: 0, width: 1920, height: 1040 };
  it("puts a widget right next to another one", () => {
    const r = snap({ x: 806, y: 140, width: 200, height: 100 }, "", [other], [], 8);
    expect(r.bounds.x).toBe(800);
    expect(r.edges).toContain("left");
    expect(r.targets).toContainEqual({ id: "b", edge: "right" });
  });
  it("lines up edges and centers on both axes at once", () => {
    const r = snap({ x: 503, y: 304, width: 300, height: 100 }, "", [other], [], 8);
    expect(r.bounds).toEqual({ x: 500, y: 300, width: 300, height: 100 });
    expect(r.edges).toEqual(expect.arrayContaining(["left", "right", "centerX"]));
  });
  it("snaps to the screen's work area", () => {
    const r = snap({ x: 1715, y: 6, width: 200, height: 100 }, "", [], [screen], 8);
    expect(r.bounds).toMatchObject({ x: 1720, y: 0 });
    expect(r.targets).toEqual([]);
  });
  it("leaves far-away widgets alone", () => {
    const start = { x: 900, y: 600, width: 200, height: 100 };
    expect(snap(start, "", [other], [], 8).bounds).toEqual(start);
  });
  it("only moves the dragged edge while resizing", () => {
    const r = snap({ x: 100, y: 100, width: 395, height: 150 }, "East", [other], [], 8);
    expect(r.bounds).toEqual({ x: 100, y: 100, width: 400, height: 150 });
    const w = snap({ x: 804, y: 400, width: 200, height: 150 }, "West", [other], [], 8);
    expect(w.bounds).toEqual({ x: 800, y: 400, width: 204, height: 150 });
  });
  it("works in physical pixels on scaled screens", () => {
    const r = snap({ x: 1612, y: 0, width: 300, height: 200 }, "", [{ ...other, x: 1000, width: 600 }], [], 8 * 1.5, 1.5);
    expect(r.bounds.x).toBe(1600);
  });
});
