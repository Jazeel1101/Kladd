import type { Point, Rect } from "@kladd/domain";
import { Effect, type Scope, Stream } from "effect";
import {
  type Display,
  decodeClients,
  decodeCursor,
  decodeMonitors,
  dispatch,
  dispatchConfig,
  displaysOf,
  events,
  originOf,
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
 * tiles) for as long as it runs. Without it Hyprland can give an overlay keyboard focus (seen with
 * the pill, X11 notification type and all), blurs what is behind their transparent parts, and
 * draws borders, shadows and an open animation round them. Succeeds once it is set; a
 * config reload drops runtime rules, so it is set again after each until the scope closes, which
 * turns it off (Lua configs only).
 * Needs Hyprland 0.53 or later.
 */
export const keepOverlayRule = (windowClass: string): Effect.Effect<void, string, Scope.Scope> => {
  const match = `^${windowClass}$`;
  const set = dispatchConfig(
    `eval hl.window_rule({ name = "kladd-overlays", match = { class = "${match}", float = true }, no_focus = true, no_initial_focus = true, no_blur = true, no_shadow = true, border_size = 0, rounding = 0, no_anim = true })`,
    `keyword windowrule match:class ${match}, match:float true, no_focus on, no_initial_focus on, no_blur on, no_shadow on, border_size 0, rounding 0, no_anim on`,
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

/**
 * Raises process `pid`'s window at `bounds` (overlay coordinates) above its other floating
 * windows: XWayland's raise requests and stacking levels don't reach Hyprland.
 */
export const raiseWindowOf = (pid: number, bounds: Rect): Effect.Effect<void, string> =>
  Effect.all([
    request("j/clients").pipe(
      Effect.flatMap((json) => Effect.mapError(decodeClients(json), String)),
    ),
    request("j/monitors").pipe(
      Effect.flatMap((json) => Effect.mapError(decodeMonitors(json), String)),
    ),
  ]).pipe(
    Effect.flatMap(([clients, monitors]) => {
      const origin = originOf(monitors);
      const found = clients.find(
        (c) =>
          c.pid === pid &&
          c.at[0] - origin.x === bounds.x &&
          c.at[1] - origin.y === bounds.y &&
          c.size[0] === bounds.width &&
          c.size[1] === bounds.height,
      );
      if (found === undefined) return Effect.void;
      const window = windowSelector(found.address);
      return dispatch(
        `hl.dsp.window.alter_zorder({ window = "${window}", mode = "top" })`,
        `alterzorder top,${window}`,
      );
    }),
  );
