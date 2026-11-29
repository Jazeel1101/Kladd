import { Clips, LoggingOverlay, OverlayWindows, Sessions } from "@kladd/core";
import { sessionState } from "@kladd/domain";
import { Menu, type MenuItemConstructorOptions, app } from "electron";
import { Context, Effect, Layer, Option, Stream } from "effect";
import { PillActions, captureMode } from "./pillActions";

/**
 * Kladd's native menu, which the menu bar item opens, and the pill on right-click: what the
 * session's state allows, the capture mode, past sessions, Settings, Quit. Built fresh each time,
 * so it always matches the session.
 */
export class PillMenu extends Context.Service<
  PillMenu,
  {
    readonly build: Effect.Effect<Menu>;
    /** Pops it up at the pointer. */
    readonly open: Effect.Effect<void>;
  }
>()("kladd/desktop/PillMenu") {}

export const PillMenuLive = Layer.effect(
  PillMenu,
  Effect.gen(function* () {
    const sessions = yield* Sessions;
    const clips = yield* Clips;
    const actions = yield* PillActions;
    const windows = yield* OverlayWindows;
    const logging = yield* LoggingOverlay;
    const context = yield* Effect.context<never>();
    // Menu clicks are Electron callbacks, so each action is forked on the app's runtime.
    const run = (effect: Effect.Effect<void>) => () => Effect.runForkWith(context)(effect);

    const build = Effect.gen(function* () {
      const state = Option.map(yield* sessions.current, sessionState);
      const clip = Option.flatten(yield* Stream.runHead(clips.changes));
      const overlay = yield* Stream.runHead(logging.changes);
      const overlayOpen = Option.exists(overlay, (now) => now.open);
      const forState: ReadonlyArray<MenuItemConstructorOptions> = Option.match(state, {
        // Auto mode is coming; until then the mode is shown, not chosen.
        onNone: () => [
          { label: "Start session", click: run(actions.start) },
          { type: "separator" },
          { label: "Manual", type: "radio", checked: captureMode === "manual" },
          { label: "Automatic (coming later)", type: "radio", enabled: false },
        ],
        onSome: (now) =>
          now === "active"
            ? [
                {
                  label: "Take screenshot",
                  accelerator: "Control+Shift+C",
                  click: run(actions.screenshot),
                },
                {
                  label: Option.isSome(clip) ? "Stop clip" : "Start clip",
                  accelerator: "Alt+Shift+C",
                  click: run(actions.clip),
                },
                { type: "separator" },
                { label: "End session", click: run(actions.end) },
              ]
            : [
                { label: "Log settings", click: run(logging.toggleSettings) },
                {
                  label: "Summary",
                  type: "checkbox",
                  checked: overlayOpen,
                  click: run(logging.toggle),
                },
                { label: "Done logging", click: run(actions.finishLogging) },
              ],
      });
      return Menu.buildFromTemplate([
        ...forState,
        { type: "separator" },
        // Opens it in any state: for trying app adapters in the app the user is in.
        overlayOpen
          ? { label: "Hide logging overlay", click: run(logging.close) }
          : { label: "Show logging overlay", click: run(logging.open) },
        { type: "separator" },
        { label: "Past sessions…", click: run(windows.show("expanded")) },
        { label: "Settings…", click: run(windows.show("settings")) },
        { label: "Quit Kladd", click: () => app.quit() },
      ]);
    }).pipe(Effect.withSpan("PillMenu.build"));

    return PillMenu.of({
      build,
      open: build.pipe(Effect.map((menu) => menu.popup())),
    });
  }),
);
