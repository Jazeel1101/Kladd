import { landingIn, placeBesidePill } from "@kladd/domain";
import { describe, expect, it } from "vite-plus/test";
import { capsule, capsuleDock, capsuleSlot } from "./capsule";

const window = { x: 440, y: 38, width: 560, height: 240 };
const screen = { x: 0, y: 38, width: 1440, height: 862 };

describe("capsuleDock", () => {
  it("is the logging-mode capsule, centred under the menu bar on the top wall", () => {
    expect(capsuleDock(window)).toEqual({
      notch: { x: 570, y: 46, width: capsule.loggingWidth, height: capsule.height },
      wall: "top",
    });
  });

  it("grows the logging overlay down out of the capsule, centred on it", () => {
    const size = { width: 416, height: 596 };
    const { bounds, join } = placeBesidePill(capsuleDock(window), size, screen);
    expect(join.side).toBe("top");
    expect(bounds.x + bounds.width / 2).toBe(720);
    expect(join.end - join.start).toBe(capsule.loggingWidth);
  });
});

describe("capsuleSlot", () => {
  it("lands a screenshot under the capsule, against the room's top", () => {
    const slot = capsuleSlot(window);
    const landed = landingIn(slot, { width: 1440, height: 900 });
    expect(landed.y).toBe(window.y + capsule.top + capsule.height + 12);
    expect(landed.x + landed.width / 2).toBe(720);
  });
});
