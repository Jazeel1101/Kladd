import { Schema } from "effect";

/** A screen rectangle in points, origin top-left of the main display (Electron's and AX's coordinates). */
export const Rect = Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  width: Schema.Finite,
  height: Schema.Finite,
});
export type Rect = typeof Rect.Type;

/** A screen point, in the same coordinates as Rect. */
export const Point = Schema.Struct({ x: Schema.Finite, y: Schema.Finite });
export type Point = typeof Point.Type;

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** A side of a rect, or an edge of the screen. */
export const Edge = Schema.Literals(["left", "right", "top", "bottom"]);
export type Edge = typeof Edge.Type;

/** Space between an overlay and the window or screen edge it sits against. */
const GAP = 8;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), Math.max(min, max));

/** `rect` moved only as far as it takes to lie `GAP` inside `screen`. */
const onScreen = (rect: Rect, screen: Rect): Rect => ({
  ...rect,
  x: Math.round(clamp(rect.x, screen.x + GAP, screen.x + screen.width - rect.width - GAP)),
  y: Math.round(clamp(rect.y, screen.y + GAP, screen.y + screen.height - rect.height - GAP)),
});

/**
 * Where a panel of `size` goes beside the `window` the student writes in, inside `screen` (the
 * work area of the window's display). Outside the window, on the side with the most room, its top
 * level with the window's (left, right) or centred on it (top, bottom). With no room outside,
 * inside the window against its `inside` edge, where it is least likely to cover the text: the
 * right by default, as text starts at the left.
 */
export const placeBesideWindow = (
  window: Rect,
  size: Size,
  screen: Rect,
  inside: Edge = "right",
): Rect => {
  // Room left over on each side once the panel and its gaps fit there.
  const room: Record<Edge, number> = {
    left: window.x - screen.x - size.width - 2 * GAP,
    right: screen.x + screen.width - (window.x + window.width) - size.width - 2 * GAP,
    top: window.y - screen.y - size.height - 2 * GAP,
    bottom: screen.y + screen.height - (window.y + window.height) - size.height - 2 * GAP,
  };
  const sides: ReadonlyArray<Edge> = ["right", "left", "bottom", "top"];
  const outside = sides.reduce((best, side) => (room[side] > room[best] ? side : best));
  const centreX = window.x + (window.width - size.width) / 2;
  const centreY = window.y + (window.height - size.height) / 2;
  if (room[outside] >= 0) {
    const at = {
      left: { x: window.x - GAP - size.width, y: window.y },
      right: { x: window.x + window.width + GAP, y: window.y },
      top: { x: centreX, y: window.y - GAP - size.height },
      bottom: { x: centreX, y: window.y + window.height + GAP },
    }[outside];
    return onScreen({ ...at, ...size }, screen);
  }
  const at = {
    left: { x: window.x + GAP, y: centreY },
    right: { x: window.x + window.width - GAP - size.width, y: centreY },
    top: { x: centreX, y: window.y + GAP },
    bottom: { x: centreX, y: window.y + window.height - GAP - size.height },
  }[inside];
  return onScreen({ ...at, ...size }, screen);
};

/** Where an overlay goes when there is no window to put it beside: vertically centred at the right edge of the screen. */
export const placeWithoutWindow = (size: Size, screen: Rect): Rect => ({
  x: screen.x + screen.width - size.width - GAP,
  y: screen.y + Math.round((screen.height - size.height) / 2),
  width: size.width,
  height: size.height,
});
