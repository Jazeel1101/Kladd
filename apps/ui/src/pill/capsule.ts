import type { Rect, ScreenshotSlot } from "@kladd/domain";

/**
 * The capsule's shape in the pill window, which main opens at the top of the work area, centred
 * (apps/desktop windows.ts). Its top edge is fixed, so it widens and narrows only sideways.
 */
export const capsule = {
  /** From the window's top, under the menu bar or notch. */
  top: 8,
  height: 36,
  radius: 18,
} as const;

/** Where a ⌃⇧C screenshot lands, under the capsule, before it drops into it. */
const landing = { width: 240, height: 150, gap: 12 } as const;

/** The room under the capsule a new screenshot lands in, against its top. `window` is in screen points. */
export const capsuleSlot = (window: Rect): ScreenshotSlot => ({
  room: {
    x: window.x + Math.round((window.width - landing.width) / 2),
    y: window.y + capsule.top + capsule.height + landing.gap,
    width: landing.width,
    height: landing.height,
  },
  hug: "top",
});
