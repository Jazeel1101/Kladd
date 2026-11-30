import { Clips, LoggingOverlay, OverlayWindows, Sessions } from "@kladd/core";
import {
  type MenuAction,
  type MenuState,
  clock,
  elapsed,
  isPaused,
  menuEntries,
  sessionState,
} from "@kladd/domain";
import { Menu, type MenuItemConstructorOptions, app } from "electron";
import { Context, DateTime, Effect, Layer, Option, PubSub, Stream } from "effect";
import { PillActions } from "./pillActions";

/**
 * Kladd's native menu, which the menu bar item opens, and the pill on right-click: what the
 * session's state allows, past sessions, Settings, Quit. Built fresh each time,
 * so it always matches the session.
 */
export class PillMenu extends Context.Service<
  PillMenu,
  {
    readonly build: Effect.Effect<Menu>;
    /** Pops it up at the pointer. */
    readonly open: Effect.Effect<void>;
    /** Each time the menu changes on its own (past sessions shown or hidden), so the tray rebuilds it. */
    readonly changes: Stream.Stream<void>;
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

    // Only the menu opens and hides past sessions, so it remembers whether they show.
    let pastOpen = false;
    const changed = yield* PubSub.unbounded<void>();
    const togglePast = Effect.suspend(() => {
      pastOpen = !pastOpen;
      return (pastOpen ? windows.show("expanded") : windows.hide("expanded")).pipe(
        Effect.andThen(PubSub.publish(changed, undefined)),
      );
    });
    const build = Effect.gen(function* () {
      const current = yield* sessions.current;
      const clip = Option.flatten(yield* Stream.runHead(clips.changes));
      const overlay = yield* Stream.runHead(logging.changes);
      const overlayOpen = Option.exists(overlay, (now) => now.open);
      const session: MenuState["session"] = Option.match(current, {
        onNone: () => ({ _tag: "None" }),
        onSome: (now) =>
          sessionState(now) !== "active"
            ? { _tag: "Logging" }
            : isPaused(now)
              ? // The time stands still while paused, so the menu, rebuilt on resume, shows it as it is.
                { _tag: "Paused", at: clock(elapsed(now, DateTime.nowUnsafe())) }
              : { _tag: "Recording", clip: Option.isSome(clip) },
      });
      const act: Record<MenuAction, Effect.Effect<void>> = {
        start: actions.start,
        screenshot: actions.screenshot,
        clip: actions.clip,
        pause: actions.pause,
        resume: actions.resume,
        end: actions.end,
        finishLogging: actions.finishLogging,
        toggleOverlay: overlayOpen ? logging.close : logging.open,
        togglePast,
        settings: windows.show("settings"),
        quit: Effect.sync(() => app.quit()),
      };
      return Menu.buildFromTemplate(
        menuEntries({ session, overlayOpen, pastOpen }).map((entry): MenuItemConstructorOptions => {
          if (entry === "separator") return { type: "separator" };
          const { label, action, accelerator } = entry;
          if (action === undefined) return { label, enabled: false };
          return {
            label,
            ...(accelerator === undefined ? {} : { accelerator }),
            click: run(act[action]),
          };
        }),
      );
    }).pipe(Effect.withSpan("PillMenu.build"));

    return PillMenu.of({
      build,
      open: build.pipe(Effect.map((menu) => menu.popup())),
      changes: Stream.fromPubSub(changed),
    });
  }),
);
