import { Clips, LoggingOverlay, Sessions } from "@kladd/core";
import { clock, elapsed, isPaused, sessionState, type Session, appName } from "@kladd/domain";
import { Tray, app, nativeImage } from "electron";
import { DateTime, Effect, Layer, Option, Schedule, Stream } from "effect";
import { join } from "node:path";
import { PillMenu } from "./pillMenu";

const icon = (name: string) =>
  nativeImage.createFromPath(join(app.getAppPath(), "assets", `${name}.png`));

/**
 * What the item shows: one glyph, recording while a session records (a clip too), idle between
 * sessions, while paused and while logging. No title; the time is in the tooltip.
 */
const look = (session: Option.Option<Session>) => {
  if (Option.isNone(session) || sessionState(session.value) !== "active") {
    return { recording: false, tip: appName };
  }
  const time = clock(elapsed(session.value, DateTime.nowUnsafe()));
  return isPaused(session.value)
    ? { recording: false, tip: `${appName}: paused at ${time}` }
    : { recording: true, tip: `${appName}: recording, ${time}` };
};

/**
 * Kladd's menu bar item (the Windows tray, a Linux AppIndicator): its home between sessions, and
 * every action by click while one records (PillMenu). The menu is rebuilt whenever the session, its
 * clip or the logging overlay changes; the tooltip's time is kept current each second.
 */
export const MenuBarLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const sessions = yield* Sessions;
    const clips = yield* Clips;
    const logging = yield* LoggingOverlay;
    const menu = yield* PillMenu;

    // macOS tints black template images to the menu bar; other trays show the images as they are,
    // most often on a dark bar.
    const darwin = process.platform === "darwin";
    const idle = icon(darwin ? "trayTemplate" : "trayLight");
    const recording = icon(darwin ? "trayRecordingTemplate" : "trayRecording");
    idle.setTemplateImage(darwin);
    recording.setTemplateImage(darwin);
    const tray = yield* Effect.acquireRelease(
      Effect.sync(() => new Tray(idle)),
      (made) => Effect.sync(() => made.destroy()),
    );

    let session = Option.none<Session>();
    let shown: ReturnType<typeof look> | null = null;
    const render = Effect.sync(() => {
      const next = look(session);
      if (shown?.recording !== next.recording) tray.setImage(next.recording ? recording : idle);
      if (shown?.tip !== next.tip) tray.setToolTip(next.tip);
      shown = next;
    });
    const rebuild = menu.build.pipe(
      Effect.tap((built) => Effect.sync(() => tray.setContextMenu(built))),
      Effect.andThen(render),
    );

    yield* Stream.mergeAll(
      [
        Stream.map(sessions.changes, (now) => void (session = now)),
        Stream.map(clips.changes, () => undefined),
        Stream.map(logging.changes, () => undefined),
        menu.changes,
      ],
      { concurrency: "unbounded" },
    ).pipe(
      Stream.runForEach(() => rebuild),
      Effect.forkScoped,
    );
    yield* render.pipe(Effect.repeat(Schedule.spaced("1 second")), Effect.forkScoped);
  }),
);
