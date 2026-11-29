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

/** Room round what the pill draws for the capsule's shadow, and the window's height for it. */
const shadowRoom = 14;

/**
 * What the pill draws, as `fit` needs it (OverlayWindows): the capsule `width` wide, or nothing
 * (null), and the landing screenshot under it while one comes in. Both are centred in the window,
 * from its top, so the window can shrink round them without moving them on screen.
 */
export const pillSize = (
  width: number | null,
  landingScreenshot: boolean,
): { readonly width: number; readonly height: number } | null => {
  if (landingScreenshot) {
    return {
      width: Math.max(width ?? 0, landing.width) + 2 * shadowRoom,
      height: capsule.top + capsule.height + landing.gap + landing.height + shadowRoom,
    };
  }
  return width === null
    ? null
    : { width: width + 2 * shadowRoom, height: capsule.top + capsule.height + shadowRoom };
};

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
