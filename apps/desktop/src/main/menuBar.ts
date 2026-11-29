import { Clips, LoggingOverlay, Sessions } from "@kladd/core";
import { clock, elapsed, isPaused, sessionState, type Session } from "@kladd/domain";
import { Tray, app, nativeImage } from "electron";
import { DateTime, Effect, Layer, Option, Schedule, Stream } from "effect";
import { join } from "node:path";
import { PillMenu } from "./pillMenu";

const icon = (name: string) =>
  nativeImage.createFromPath(join(app.getAppPath(), "assets", `${name}.png`));

/**
 * What the item shows: Kladd's symbol, or a red dot and the running time while a session records;
 * paused, the symbol again and the frozen time, marked paused.
 */
const look = (session: Option.Option<Session>, clip: Option.Option<DateTime.Utc>) => {
  const now = DateTime.nowUnsafe();
  if (Option.isNone(session) || sessionState(session.value) !== "active") {
    return { recording: false, title: "", tip: "Kladd" };
  }
  const time = clock(elapsed(session.value, now));
  if (isPaused(session.value)) {
    return { recording: false, title: `❚❚ ${time}`, tip: `Kladd: paused at ${time}` };
  }
  const title = Option.match(clip, {
    onNone: () => time,
    onSome: (start) => `Clip ${clock(DateTime.distance(start, now))} · ${time}`,
  });
  return { recording: true, title, tip: `Kladd: recording, ${time}` };
};

/**
 * Kladd's menu bar item (the Windows tray, a Linux AppIndicator): its home between sessions, and
 * every action by click while one records (PillMenu). The menu is rebuilt whenever the session, its
 * clip or the logging overlay changes, and the running time ticks each second (shown on macOS).
 */
export const MenuBarLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const sessions = yield* Sessions;
    const clips = yield* Clips;
    const logging = yield* LoggingOverlay;
    const menu = yield* PillMenu;

    // macOS tints a black template image to the menu bar; other trays show the image as it is,
    // most often on a dark bar.
    const idle = icon(process.platform === "darwin" ? "trayTemplate" : "trayLight");
    idle.setTemplateImage(process.platform === "darwin");
    const recording = icon("trayRecording");
    const tray = yield* Effect.acquireRelease(
      Effect.sync(() => new Tray(idle)),
      (made) => Effect.sync(() => made.destroy()),
    );

    let session = Option.none<Session>();
    let clip = Option.none<DateTime.Utc>();
    let shown: ReturnType<typeof look> | null = null;
    const render = Effect.sync(() => {
      const next = look(session, clip);
      if (shown?.recording !== next.recording) tray.setImage(next.recording ? recording : idle);
      if (shown?.title !== next.title) tray.setTitle(next.title, { fontType: "monospacedDigit" });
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
        Stream.map(clips.changes, (now) => void (clip = now)),
        Stream.map(logging.changes, () => undefined),
      ],
      { concurrency: "unbounded" },
    ).pipe(
      Stream.runForEach(() => rebuild),
      Effect.forkScoped,
    );
    yield* render.pipe(Effect.repeat(Schedule.spaced("1 second")), Effect.forkScoped);
  }),
);
