import { InkCanvas, OverlayWindows } from "@kladd/core";
import {
  placeWithoutWindow,
  type Point,
  type Rect,
  type Size,
  type InkFrame,
  type WindowKind,
  emptyInk,
  appName,
} from "@kladd/domain";
import {
  type HyprlandLayout,
  hyprlandLayout,
  keepOverlayRule,
  onHyprland,
  pinWindowsOf,
  placeWindowOf,
  raiseWindowOf,
  returnFocusFrom,
  windowTitle,
} from "@kladd/platform-linux";
import { BrowserWindow, app, screen } from "electron";
import { Deferred, Effect, Layer, Schedule, SubscriptionRef } from "effect";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Set by scripts/dev.ts. Unset in production, where the built UI is loaded from disk. */
const devServerUrl = process.env["KLADD_UI_URL"];

const preloadPath = fileURLToPath(new URL("../preload/index.cjs", import.meta.url));

const uiIndexPath = app.isPackaged
  ? join(app.getAppPath(), "ui", "index.html")
  : join(app.getAppPath(), "..", "ui", "dist", "index.html");

/** True when a renderer URL is our UI. Used to reject RPC connections from anything else. */
export const isAppUrl = (url: string): boolean =>
  devServerUrl !== undefined ? url.startsWith(devServerUrl) : url.startsWith("file://");

interface WindowSpec {
  readonly size: Size;
  /** Overlays float over other apps and never take focus when shown. Settings is the only non-overlay. */
  readonly overlay: boolean;
  /** No macOS window shadow: the surface draws its own, or has none. */
  readonly noShadow?: true;
  /** Never becomes the key window, even when clicked: it has nothing to type into. */
  readonly unfocusable?: true;
  /**
   * Larger than what it draws: it starts letting clicks through, and the UI turns that off over
   * the parts it draws. On Linux, where a window can't let clicks through and still see the
   * pointer, it takes every click instead, and the UI shrinks it to what it draws (`fit`).
   */
  readonly clickThrough?: true;
  /** Covers the whole work area instead of opening at `size`. */
  readonly fill?: true;
  /** Floats above the other overlays, so nothing Kladd shows covers it. */
  readonly onTop?: true;
  /** Where the window opens when the caller gives no bounds. */
  readonly position: (size: Size, workArea: Rect) => { x: number; y: number };
  /**
   * A window that only plays an animation over everything, the menu bar and pill included: it
   * never takes the pointer or focus, and keeps animating while it is hidden.
   */
  readonly effect?: true;
}

/**
 * Every window Kladd has. Adding one starts with a WindowKind in packages/domain/src/Window.ts.
 */
const windowTable: Record<WindowKind, WindowSpec> = {
  pill: {
    // The capsule under the menu bar, top centre, and room below it for a landing screenshot and
    // for the capsule to widen (apps/ui/src/pill/capsule.ts). Clicks pass through all but the capsule.
    size: { width: 560, height: 240 },
    overlay: true,
    noShadow: true,
    clickThrough: true,
    onTop: true,
    // Read by the UI from where the window opens, so it never moves.
    position: (size, area) => ({
      x: area.x + Math.round((area.width - size.width) / 2),
      y: area.y,
    }),
  },
  logging: {
    // The 300×400 panel and the 48 pt tab that hangs under its left or right corner. Clicks pass
    // through the empty strip beside the tab. macOS draws the shadow from what the UI draws.
    size: { width: 300, height: 448 },
    overlay: true,
    unfocusable: true,
    clickThrough: true,
    // Normally placed beside the writing app by core's LoggingOverlay; this is only the fallback.
    position: placeWithoutWindow,
  },
  expanded: {
    // The overlays' 300×400 panel (apps/ui/src/lib/OverlayShell.tsx). The menu shows and hides it.
    size: { width: 300, height: 400 },
    overlay: true,
    position: centred,
  },
  settings: {
    size: { width: 640, height: 480 },
    overlay: false,
    position: centred,
  },
  flight: {
    // Always shown over the whole main display (core's Screenshots); this is only the fallback.
    size: { width: 1440, height: 900 },
    overlay: true,
    noShadow: true,
    position: () => ({ x: 0, y: 0 }),
    effect: true,
  },
  ink: {
    // Always shown over the whole main display (InkCanvasLive); this is only the fallback.
    size: { width: 1440, height: 900 },
    overlay: true,
    noShadow: true,
    position: () => ({ x: 0, y: 0 }),
    effect: true,
  },
};

function centred(size: Size, area: Rect) {
  return {
    x: area.x + Math.round((area.width - size.width) / 2),
    y: area.y + Math.round((area.height - size.height) / 2),
  };
}

/**
 * Under Hyprland, its monitors instead of Electron's (docs/internals/linux.md): XWayland's own list
 * has no room for bars such as waybar, and calls another monitor primary. Null elsewhere.
 */
let hyprland: HyprlandLayout | null = null;

const mainDisplay = (): Rect => hyprland?.displays[0]?.bounds ?? screen.getPrimaryDisplay().bounds;

/** How far `point` is from `area`, squared; 0 inside it. */
const distance = (area: Rect, point: Point) => {
  const dx = Math.max(area.x - point.x, 0, point.x - (area.x + area.width));
  const dy = Math.max(area.y - point.y, 0, point.y - (area.y + area.height));
  return dx * dx + dy * dy;
};

// By centre point, not overlap: a caret is 0 wide, and getDisplayMatching gives a rect with no area
// the key window's display, which may not be the caret's.
const workArea = (near: Rect | null): Rect => {
  const centre =
    near === null
      ? null
      : { x: Math.round(near.x + near.width / 2), y: Math.round(near.y + near.height / 2) };
  const displays = hyprland?.displays ?? [];
  if (displays.length === 0) {
    return centre === null
      ? screen.getPrimaryDisplay().workArea
      : screen.getDisplayNearestPoint(centre).workArea;
  }
  const nearest =
    centre === null
      ? displays[0]
      : displays.reduce((best, d) =>
          distance(d.bounds, centre) < distance(best.bounds, centre) ? d : best,
        );
  return (nearest ?? displays[0])?.workArea ?? screen.getPrimaryDisplay().workArea;
};

const overlayOptions = {
  frame: false,
  transparent: true,
  resizable: false,
  movable: false,
  minimizable: false,
  maximizable: false,
  fullscreenable: false,
  skipTaskbar: true,
  hasShadow: true,
  // A non-activating panel: clicks reach it without stealing key focus from the writing app. On
  // Linux, an X11 notification, which Hyprland floats; Kladd's window rule keeps focus away.
  type: process.platform === "linux" ? "notification" : "panel",
} satisfies Electron.BrowserWindowConstructorOptions;

/** Where a window opens when the caller gives no bounds. */
const defaultBounds = (spec: WindowSpec, area: Rect): Rect =>
  spec.fill ? area : { ...spec.size, ...spec.position(spec.size, area) };

const createWindow = (kind: WindowKind) => {
  const spec = windowTable[kind];
  const window = new BrowserWindow({
    ...(spec.overlay ? overlayOptions : { title: appName }),
    ...(spec.noShadow ? { hasShadow: false } : {}),
    ...(spec.unfocusable ? { focusable: false } : {}),
    ...(spec.effect ? { focusable: false, enableLargerThanScreen: true } : {}),
    // Already where it opens, so its UI reads its real position while it loads (the pill does).
    ...defaultBounds(spec, workArea(null)),
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: spec.effect !== true,
    },
  });
  if (spec.overlay) {
    // Effects go above the menu bar and every other overlay, the pill included, so they can fly
    // into them. The relative level lifts the pill one step above the other overlays (macOS only).
    if (spec.effect) window.setAlwaysOnTop(true, "screen-saver");
    else window.setAlwaysOnTop(true, "floating", spec.onTop ? 1 : 0);
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }
  if (spec.clickThrough && process.platform !== "linux")
    window.setIgnoreMouseEvents(true, { forward: true });
  // Effects never take the pointer, not even to see it move.
  if (spec.effect) window.setIgnoreMouseEvents(true);
  // Hyprland finds each window by its title (placeWindowOf), so the page's title can't replace it.
  if (process.platform === "linux") {
    window.setTitle(windowTitle(kind));
    window.on("page-title-updated", (event) => event.preventDefault());
  }
  return window;
};

/** The UI renders the window named by the hash (apps/ui/src/main.tsx). */
const loadWindow = (window: BrowserWindow, kind: WindowKind) =>
  devServerUrl !== undefined
    ? Effect.tryPromise(() => window.loadURL(`${devServerUrl}#${kind}`)).pipe(
        // The Vite dev server may still be starting.
        Effect.retry({ schedule: Schedule.spaced("250 millis"), times: 40 }),
      )
    : Effect.tryPromise(() => window.loadFile(uiIndexPath, { hash: kind }));

/** OverlayWindows port: creates each window on first use and reuses it after that. */
export const OverlayWindowsLive = Layer.effect(
  OverlayWindows,
  Effect.gen(function* () {
    // Each window with its load. Both are stored before anything yields, so concurrent callers share
    // one window, and the load runs in the layer's scope, so a cancelled caller can't abandon it.
    const open = new Map<
      WindowKind,
      { readonly window: BrowserWindow; readonly loaded: Deferred.Deferred<void> }
    >();
    const scope = yield* Effect.scope;
    const onLinuxHyprland = process.platform === "linux" && onHyprland();
    const refreshLayout = onLinuxHyprland
      ? hyprlandLayout.pipe(
          Effect.tap((layout) => Effect.sync(() => void (hyprland = layout))),
          Effect.catch((reason) => Effect.logWarning("Could not read Hyprland's monitors", reason)),
        )
      : Effect.void;
    yield* refreshLayout;
    if (onLinuxHyprland) {
      // Set before any window opens: Hyprland applies rules as a window maps. XWayland windows'
      // class is the app's name.
      yield* keepOverlayRule(app.getName().toLowerCase()).pipe(
        Effect.catch((reason) =>
          Effect.logWarning("Could not set Hyprland's overlay rule", reason),
        ),
      );
      yield* returnFocusFrom(process.pid).pipe(
        Effect.catch((reason) => Effect.logWarning("Stopped returning focus from Kladd", reason)),
        Effect.forkScoped,
      );
    }
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => open.forEach(({ window }) => window.isDestroyed() || window.destroy())),
    );

    const get = Effect.fn("OverlayWindows.get")(function* (kind: WindowKind) {
      let entry = open.get(kind);
      if (entry === undefined || entry.window.isDestroyed()) {
        const created = {
          window: createWindow(kind),
          loaded: Deferred.makeUnsafe<void>(),
        };
        open.set(kind, created);
        yield* loadWindow(created.window, kind).pipe(
          Effect.orDie,
          // A window that failed to load is dropped, so the next show creates it again.
          Effect.tapCause(() =>
            Effect.sync(() => {
              if (open.get(kind) === created) open.delete(kind);
              if (!created.window.isDestroyed()) created.window.destroy();
            }),
          ),
          Deferred.into(created.loaded),
          Effect.forkIn(scope),
        );
        entry = created;
      }
      yield* Deferred.await(entry.loaded);
      return entry.window;
    });

    const show = Effect.fn("OverlayWindows.show")(function* (kind: WindowKind, bounds?: Rect) {
      yield* refreshLayout;
      const spec = windowTable[kind];
      const window = yield* get(kind);
      const area = workArea(bounds ?? null);
      const target = bounds ?? defaultBounds(spec, area);
      if (onLinuxHyprland && window.isVisible()) yield* place(kind, target);
      // Animate only moves of a window that is already on screen.
      else window.setBounds(target, window.isVisible());
      if (spec.overlay) {
        window.showInactive();
        // Electron 43+ on X11 drops a window's click-through on its next show or move.
        if (spec.effect && process.platform === "linux") window.setIgnoreMouseEvents(true);
        // Without macOS's relative levels, the onTop overlays are raised over the one just shown.
        if (process.platform !== "darwin" && spec.onTop !== true && spec.effect !== true) {
          for (const [other, entry] of open) {
            if (!windowTable[other].onTop || !entry.window.isVisible()) continue;
            entry.window.moveTop();
            // Hyprland ignores XWayland's raise.
            if (onLinuxHyprland) {
              yield* raiseWindowOf(process.pid, windowTitle(other)).pipe(
                Effect.ignore,
                Effect.delay("100 millis"),
                Effect.forkIn(scope),
              );
            }
          }
        }
        // Hyprland pins a window only once it is mapped, and forgets it when it is hidden.
        if (onLinuxHyprland) {
          yield* pinWindowsOf(process.pid).pipe(
            Effect.ignore,
            Effect.repeat({ schedule: Schedule.spaced("100 millis"), times: 5 }),
            Effect.forkIn(scope),
          );
        }
      } else {
        window.show();
        window.focus();
      }
    });

    const hide = (kind: WindowKind) =>
      Effect.sync(() => {
        const window = open.get(kind)?.window;
        if (window !== undefined && !window.isDestroyed()) window.hide();
      }).pipe(Effect.withSpan("OverlayWindows.hide"));

    const moveTo = Effect.fn("OverlayWindows.moveTo")(function* (
      kind: WindowKind,
      position: Point,
    ) {
      const window = yield* get(kind);
      if (onLinuxHyprland) {
        const { width, height } = window.getBounds();
        return yield* place(kind, { ...position, width, height });
      }
      window.setPosition(Math.round(position.x), Math.round(position.y), false);
    });

    /** Under Hyprland, which places a mapped window where Electron can't (placeWindowOf). */
    const place = (kind: WindowKind, bounds: Rect) =>
      placeWindowOf(process.pid, windowTitle(kind), bounds).pipe(
        Effect.catch((reason) => Effect.logWarning(`Could not place the ${kind} window`, reason)),
      );

    const setClickThrough = Effect.fn("OverlayWindows.setClickThrough")(function* (
      kind: WindowKind,
      clickThrough: boolean,
    ) {
      if (process.platform === "linux") return;
      const window = yield* get(kind);
      window.setIgnoreMouseEvents(clickThrough, { forward: true });
    });

    const fit = Effect.fn("OverlayWindows.fit")(function* (kind: WindowKind, size: Size | null) {
      if (process.platform !== "linux") return;
      const window = yield* get(kind);
      // A window can't be empty; 1 point is too small to be in the way.
      const { width, height } = size ?? { width: 1, height: 1 };
      const opened = defaultBounds(windowTable[kind], workArea(null));
      const bounds = {
        x: opened.x + Math.round((opened.width - width) / 2),
        y: opened.y,
        width: Math.round(width),
        height: Math.round(height),
      };
      if (onLinuxHyprland && window.isVisible()) return yield* place(kind, bounds);
      window.setBounds(bounds);
    });

    return OverlayWindows.of({
      show,
      hide,
      prepare: (kind) => get(kind).pipe(Effect.asVoid),
      moveTo,
      setClickThrough,
      fit,
      size: (kind) => windowTable[kind].size,
      workArea: (near) => Effect.sync(() => workArea(near)),
      mainDisplay: Effect.sync(mainDisplay),
    });
  }),
);

/**
 * The pill is shown at startup and stays: it draws nothing without a session, and lets clicks
 * through everywhere but the capsule.
 */
export const PillLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const windows = yield* OverlayWindows;
    yield* windows.show("pill");
  }),
);

const drawsNothing = (frame: InkFrame) => frame.live === null && frame.fading.length === 0;

/**
 * InkCanvas port: the ink window over the main display, shown only while it draws something, so
 * typing with ⇧ never maps a window. Its UI draws `frames` (apps/ui/src/ink/).
 */
export const InkCanvasLive = Layer.effect(
  InkCanvas,
  Effect.gen(function* () {
    const windows = yield* OverlayWindows;
    const now = yield* SubscriptionRef.make(emptyInk);
    // Loaded now, so the first stroke doesn't wait for the ink window's UI. Only Linux draws ink here.
    if (process.platform === "linux") yield* Effect.forkScoped(windows.prepare("ink"));
    const draw = Effect.fn("InkCanvas.draw")(function* (frame: InkFrame) {
      const before = yield* SubscriptionRef.getAndSet(now, frame);
      if (drawsNothing(frame) && !drawsNothing(before)) yield* windows.hide("ink");
      else if (!drawsNothing(frame) && drawsNothing(before))
        yield* windows.show("ink", yield* windows.mainDisplay);
    });
    return InkCanvas.of({ draw, frames: SubscriptionRef.changes(now) });
  }),
);
