import { assert, describe, it } from "@effect/vitest";
import { placeBesideWindow, placeWithoutWindow } from "./Placement";

const screen = { x: 0, y: 25, width: 1440, height: 875 };
const size = { width: 320, height: 460 };

describe("placeBesideWindow", () => {
  it("goes outside the window, on the side with the most room, level with its top", () => {
    const window = { x: 100, y: 100, width: 800, height: 600 };
    assert.deepStrictEqual(placeBesideWindow(window, size, screen), {
      x: 908,
      y: 100,
      width: 320,
      height: 460,
    });
    const onTheRight = { x: 600, y: 100, width: 800, height: 600 };
    assert.strictEqual(placeBesideWindow(onTheRight, size, screen).x, 600 - 8 - 320);
  });

  it("goes above or below a wide window when only there is room", () => {
    const wide = { x: 0, y: 25, width: 1440, height: 300 };
    assert.deepStrictEqual(placeBesideWindow(wide, size, screen), {
      x: 560,
      y: 333,
      width: 320,
      height: 460,
    });
  });

  it("stays on screen when the window's top is near the screen's bottom", () => {
    const low = { x: 100, y: 700, width: 800, height: 190 };
    const placed = placeBesideWindow(low, size, screen);
    assert.strictEqual(placed.x, 908);
    assert.strictEqual(placed.y + placed.height, 900 - 8);
  });

  it("goes inside a window that fills the screen, against its right edge, centred", () => {
    assert.deepStrictEqual(placeBesideWindow(screen, size, screen), {
      x: 1440 - 8 - 320,
      y: 25 + Math.round((875 - 460) / 2),
      width: 320,
      height: 460,
    });
  });

  it("goes inside against the edge the app asks for", () => {
    assert.strictEqual(placeBesideWindow(screen, size, screen, "left").x, 8);
  });

  it("stays on the window's display", () => {
    const right = { x: 1440, y: 0, width: 1920, height: 1080 };
    const window = { x: 1500, y: 50, width: 1700, height: 900 };
    const placed = placeBesideWindow(window, size, right);
    assert.isAtLeast(placed.x, 1440);
    assert.isAtMost(placed.x + placed.width, 1440 + 1920);
  });
});

describe("placeWithoutWindow", () => {
  it("centres the overlay vertically at the right edge", () => {
    assert.deepStrictEqual(placeWithoutWindow(size, screen), {
      x: 1440 - 320 - 8,
      y: 25 + Math.round((875 - 460) / 2),
      width: 320,
      height: 460,
    });
  });
});
