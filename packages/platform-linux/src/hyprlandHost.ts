import type { Point, Rect } from "@kladd/domain";
import { Effect, Schedule, type Scope, Stream } from "effect";
import {
  type Display,
  decodeActiveWindow,
  decodeClients,
  decodeCursor,
  decodeMonitors,
  dispatch,
  dispatchConfig,
  displaysOf,
  events,
  originOf,
  parseEvent,
  request,
  windowSelector,
} from "./hyprland";

/**
 * What Electron can't do for Kladd's overlays under Hyprland, for apps/desktop's windows.ts. Each
 * fails with a reason outside Hyprland. See docs/internals/linux.md.
 */

/** Hyprland's monitors for the overlays, and where overlay coordinates start in Hyprland's. */
export interface HyprlandLayout {
  /** The main one first, each with the room bars such as waybar leave. */
  readonly displays: ReadonlyArray<Display>;
  readonly origin: Point;
}

export const hyprlandLayout: Effect.Effect<HyprlandLayout, string> = request("j/monitors").pipe(
  Effect.flatMap((json) => Effect.mapError(decodeMonitors(json), String)),
  Effect.map((monitors) => ({ displays: displaysOf(monitors), origin: originOf(monitors) })),
);

/** The pointer in overlay coordinates, from `origin` (HyprlandLayout). XWayland can't see it over Wayland windows. */
export const hyprlandCursor = (origin: Point): Effect.Effect<Point, string> =>
  request("j/cursorpos").pipe(
    Effect.flatMap((json) => Effect.mapError(decodeCursor(json), String)),
    Effect.map((cursor) => ({ x: cursor.x - origin.x, y: cursor.y - origin.y })),
  );

/**
 * Pins every window of process `pid` that isn't yet, so it shows on every workspace: Hyprland
 * ignores X11's sticky state. Hyprland forgets the pin when a window is hidden, so this runs after
 * each show.
 */
export const pinWindowsOf = (pid: number): Effect.Effect<void, string> =>
  request("j/clients").pipe(
    Effect.flatMap((json) => Effect.mapError(decodeClients(json), String)),
    Effect.flatMap((clients) =>
      Effect.forEach(
        clients.filter((c) => c.pid === pid && c.floating && !c.pinned),
        (c) => {
          const window = windowSelector(c.address);
          return dispatch(`hl.dsp.window.pin({ window = "${window}" })`, `pin ${window}`);
        },
        { discard: true },
      ),
    ),
  );

/** An Electron accelerator, such as "Control+Shift+C", as Hyprland's keys: "CTRL + SHIFT + C". */
export const hyprlandKeys = (accelerator: string): string =>
  accelerator
    .split("+")
    .map(
      (key) =>
        ({ Control: "CTRL", Ctrl: "CTRL", Alt: "ALT", Shift: "SHIFT", Super: "SUPER" })[key] ?? key,
    )
    .join(" + ");

/** The socket2 line Hyprland's `event` dispatcher sends for a Kladd shortcut. */
export const shortcutEvent = (accelerator: string): string => `custom>>kladd:${accelerator}`;

/**
 * Removes every Hyprland bind on `accelerator`'s keys, such as the one a Kladd killed mid-session
 * left behind: runtime binds last until Hyprland reloads its config.
 */
export const hyprlandUnbind = (accelerator: string): Effect.Effect<void, string> => {
  const keys = hyprlandKeys(accelerator);
  const classicKeys = keys.split(" + ");
  const key = classicKeys.pop() ?? "";
  return dispatchConfig(
    `eval hl.unbind("${keys}")`,
    `keyword unbind ${classicKeys.join(" ")},${key}`,
  ).pipe(Effect.asVoid);
};

/**
 * Each press of `accelerator` in any app, through a Hyprland bind that sends a custom event:
 * Electron's own global shortcuts are X11 grabs, which XWayland only gets while one of its own
 * windows has focus. The bind replaces any other on those keys, in Lua, else as a classic
 * keyword; it is added again after a config reload drops it, and removed when the stream ends.
 */
export const hyprlandShortcut = (accelerator: string): Stream.Stream<void, string> => {
  const keys = hyprlandKeys(accelerator);
  const classicKeys = keys.split(" + ");
  const key = classicKeys.pop() ?? "";
  const mods = classicKeys.join(" ");
  const unbind = hyprlandUnbind(accelerator);
  // Unbound first: a Kladd that was killed left its bind, which would fire the action twice.
  const bind = Effect.ignore(unbind).pipe(
    Effect.andThen(
      dispatchConfig(
        `eval hl.bind("${keys}", hl.dsp.event("kladd:${accelerator}"))`,
        `keyword bind ${mods},${key},event,kladd:${accelerator}`,
      ),
    ),
  );
  const line = shortcutEvent(accelerator);
  return Stream.unwrap(
    Effect.acquireRelease(bind, () => Effect.ignore(unbind)).pipe(
      Effect.as(
        events.pipe(
          Stream.filterEffect((event) =>
            event.startsWith("configreloaded>>")
              ? Effect.as(Effect.ignore(bind), false)
              : Effect.succeed(event === line),
          ),
          Stream.map(() => undefined),
        ),
      ),
    ),
  );
};

/**
 * Keeps a window rule for the floating windows of class `windowClass` (Kladd's overlays; Settings
 * tiles) for as long as it runs: no focus when they map or the pointer passes over them, no blur
 * behind their transparent parts, and no border, shadow or open animation. It can't refuse them
 * focus outright: Hyprland drops clicks on a `no_focus` window, so a click focuses one, and
 * returnFocusFrom hands focus back. Succeeds once it is set; a
 * config reload drops runtime rules, so it is set again after each until the scope closes, which
 * turns it off (Lua configs only).
 * Needs Hyprland 0.53 or later.
 */
export const keepOverlayRule = (windowClass: string): Effect.Effect<void, string, Scope.Scope> => {
  const match = `^${windowClass}$`;
  const set = dispatchConfig(
    `eval hl.window_rule({ name = "kladd-overlays", match = { class = "${match}", float = true }, no_focus = false, no_initial_focus = true, no_follow_mouse = true, no_blur = true, no_shadow = true, border_size = 0, rounding = 0, no_anim = true })`,
    `keyword windowrule match:class ${match}, match:float true, no_initial_focus on, no_follow_mouse on, no_blur on, no_shadow on, border_size 0, rounding 0, no_anim on`,
  );
  const remove = request(`eval hl.window_rule({ name = "kladd-overlays", enabled = false })`);
  return Effect.acquireRelease(set, () => Effect.ignore(remove)).pipe(
    Effect.andThen(
      events.pipe(
        Stream.filter((event) => event.startsWith("configreloaded>>")),
        Stream.runForEach(() => Effect.ignore(set)),
        Effect.ignore,
        Effect.forkScoped,
      ),
    ),
    Effect.asVoid,
  );
};

/** Kladd's window of `kind` as Hyprland lists it: Kladd titles each one after its kind (windows.ts). */
export const windowTitle = (kind: string) => `Kladd ${kind}`;

/** Process `pid`'s window titled `title`, or fails until it is mapped. */
const windowOf = (pid: number, title: string) =>
  Effect.all([
    request("j/clients").pipe(
      Effect.flatMap((json) => Effect.mapError(decodeClients(json), String)),
    ),
    request("j/monitors").pipe(
      Effect.flatMap((json) => Effect.mapError(decodeMonitors(json), String)),
    ),
  ]).pipe(
    Effect.flatMap(([clients, monitors]) => {
      const found = clients.find((c) => c.pid === pid && c.title === title);
      return found === undefined
        ? Effect.fail(`No window titled ${title}`)
        : Effect.succeed({ window: windowSelector(found.address), origin: originOf(monitors) });
    }),
  );

/**
 * Raises process `pid`'s window titled `title` above its other floating windows: XWayland's raise
 * requests and stacking levels don't reach Hyprland.
 */
export const raiseWindowOf = (pid: number, title: string): Effect.Effect<void, string> =>
  windowOf(pid, title).pipe(
    Effect.flatMap(({ window }) =>
      dispatch(
        `hl.dsp.window.alter_zorder({ window = "${window}", mode = "top" })`,
        `alterzorder top,${window}`,
      ),
    ),
  );

/**
 * Moves and sizes process `pid`'s window titled `title` to `bounds` (overlay coordinates). Once a
 * window is mapped, Electron's own moves land elsewhere: XWayland's monitors don't line up with
 * Hyprland's. Waits briefly for a window that is still mapping.
 */
export const placeWindowOf = (
  pid: number,
  title: string,
  bounds: Rect,
): Effect.Effect<void, string> =>
  windowOf(pid, title).pipe(
    Effect.retry({ schedule: Schedule.spaced("50 millis"), times: 10 }),
    Effect.flatMap(({ window, origin }) => {
      const x = Math.round(bounds.x + origin.x);
      const y = Math.round(bounds.y + origin.y);
      const width = Math.round(bounds.width);
      const height = Math.round(bounds.height);
      return dispatch(
        `hl.dsp.window.resize({ window = "${window}", x = ${width}, y = ${height} })`,
        `resizewindowpixel exact ${width} ${height},${window}`,
      ).pipe(
        Effect.andThen(
          dispatch(
            `hl.dsp.window.move({ window = "${window}", x = ${x}, y = ${y} })`,
            `movewindowpixel exact ${x} ${y},${window}`,
          ),
        ),
      );
    }),
  );

/**
 * Whenever a floating window of process `pid` (an overlay of Kladd's; Settings tiles) gets focus,
 * as a click on it gives it, focus goes straight back to the window that had it: the overlays have
 * nothing to type into, and the student keeps typing where they were.
 */
export const returnFocusFrom = Effect.fn("Hyprland.returnFocusFrom")(function* (pid: number) {
  // The window in front as Kladd starts, which a first click on an overlay hands focus back to.
  let last = yield* request("j/activewindow").pipe(
    Effect.flatMap((json) => Effect.mapError(decodeActiveWindow(json), String)),
    Effect.map((window) => ("address" in window && window.pid !== pid ? window.address : null)),
    Effect.orElseSucceed(() => null),
  );
  yield* events.pipe(
    Stream.map(parseEvent),
    Stream.filter((event) => event?.name === "activewindowv2" && event.data !== ""),
    Stream.runForEach((event) =>
      request("j/clients").pipe(
        Effect.flatMap((json) => Effect.mapError(decodeClients(json), String)),
        Effect.flatMap((clients) => {
          const address = `0x${event?.data.replace(/^0x/, "") ?? ""}`;
          const focused = clients.find((c) => c.address === address);
          const overlay = focused !== undefined && focused.pid === pid && focused.floating;
          if (!overlay) {
            last = address;
            return Effect.void;
          }
          if (last === null) return Effect.void;
          const window = windowSelector(last);
          return dispatch(`hl.dsp.focus({ window = "${window}" })`, `focuswindow ${window}`);
        }),
        Effect.ignore,
      ),
    ),
  );
});
