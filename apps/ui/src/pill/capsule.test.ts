import { landingIn } from "@kladd/domain";
import { describe, expect, it } from "vite-plus/test";
import { capsule, capsuleSlot, pillSize } from "./capsule";

const window = { x: 440, y: 38, width: 560, height: 240 };

describe("capsuleSlot", () => {
  it("lands a screenshot under the capsule, against the room's top", () => {
    const slot = capsuleSlot(window);
    const landed = landingIn(slot, { width: 1440, height: 900 });
    expect(landed.y).toBe(window.y + capsule.top + capsule.height + 12);
    expect(landed.x + landed.width / 2).toBe(720);
  });
});

describe("pillSize", () => {
  it("is nothing when the capsule shows nothing", () => {
    expect(pillSize(null, false)).toBeNull();
  });

  it("is the capsule with room for its shadow, from the window's top", () => {
    expect(pillSize(120, false)).toEqual({ width: 148, height: 58 });
  });

  it("makes room under the capsule for a landing screenshot, even with no capsule", () => {
    expect(pillSize(120, true)).toEqual({ width: 268, height: 220 });
    expect(pillSize(null, true)).toEqual({ width: 268, height: 220 });
  });
});
