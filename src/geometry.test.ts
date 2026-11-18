import { expect, it } from "vitest";
import { gestureBounds } from "./geometry";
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
