import { landingIn } from "@kladd/domain";
import { describe, expect, it } from "vite-plus/test";
import { capsule, capsuleSlot } from "./capsule";

const window = { x: 440, y: 38, width: 560, height: 240 };

describe("capsuleSlot", () => {
  it("lands a screenshot under the capsule, against the room's top", () => {
    const slot = capsuleSlot(window);
    const landed = landingIn(slot, { width: 1440, height: 900 });
    expect(landed.y).toBe(window.y + capsule.top + capsule.height + 12);
    expect(landed.x + landed.width / 2).toBe(720);
  });
});
