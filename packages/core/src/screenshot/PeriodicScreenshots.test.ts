import { assert, describe, it } from "@effect/vitest";
import { RedactionFailed, emptyFocus, periodicInterval } from "@kladd/domain";
import { Duration, Effect, Layer, Logger, Option, Ref, Stream } from "effect";
import { TestClock } from "effect/testing";
import { LoggingOverlay } from "../logging/LoggingOverlay";
import { SessionStore } from "../ports/SessionStore";
import { Clips } from "../session/Clips";
import { Sessions } from "../session/Sessions";
import {
  AppAdaptersTest,
  ClipCaptureTest,
  FocusTrackerTest,
  IdsTest,
  OverlayWindowsLog,
  OverlayWindowsTest,
  RedactorLog,
  RedactorTest,
  ScreenCaptureTest,
  SessionCaptureTest,
  SessionStoreTest,
  SummaryAgentTest,
  TextRecognizerTest,
  TranscriberTest,
  VideoFramesTest,
} from "../testing";
import { PeriodicScreenshots } from "./PeriodicScreenshots";
import { Screenshots } from "./Screenshots";

const word = { text: "Kari", line: 1, x: 10, y: 10, width: 40, height: 12 };

const kladd = (
  redactor = RedactorTest({ text: "<PERSON>", entities: ["PERSON"] }),
  focus = FocusTrackerTest(),
  capture = ScreenCaptureTest.granted,
) =>
  PeriodicScreenshots.layer.pipe(
    Layer.provideMerge(Sessions.layer),
    Layer.provide(LoggingOverlay.layer),
    Layer.provideMerge(Layer.mergeAll(Clips.layer, Screenshots.layer)),
    Layer.provideMerge(
      Layer.mergeAll(
        capture,
        IdsTest,
        focus,
        AppAdaptersTest(),
        OverlayWindowsTest,
        SessionCaptureTest(),
        TranscriberTest(),
        SummaryAgentTest(),
        ClipCaptureTest(),
        VideoFramesTest(),
        TextRecognizerTest([word]),
        redactor,
        SessionStoreTest(),
      ),
    ),
  );

/** Logs only each line's level, into `levels`. */
const loggingLevels = (levels: Array<string>) =>
  Logger.layer([Logger.make(({ logLevel }) => void levels.push(logLevel))]);

/** Lets the loop, which starts as the session does, reach its sleep. */
const settle = Effect.gen(function* () {
  for (let i = 0; i < 20; i++) yield* Effect.yieldNow;
});

/** Moves the clock on, letting the loop run before and after. */
const after = Effect.fn("after")(function* (duration: Duration.Input) {
  yield* settle;
  yield* TestClock.adjust(duration);
  yield* settle;
});

/** The active session's saved periodic screenshots. */
const saved = Effect.gen(function* () {
  const session = Option.getOrThrow(yield* (yield* Sessions).current);
  const store = yield* SessionStore;
  return (yield* store.read(`/sessions/${session.id}`)).periodic;
});

describe("PeriodicScreenshots", () => {
  it.effect("saves one redacted screenshot every interval of an active session", () =>
    Effect.gen(function* () {
      yield* (yield* Sessions).start("manual");
      yield* after(Duration.subtract(periodicInterval, Duration.seconds(1)));
      assert.deepStrictEqual(yield* saved, []);
      yield* after(Duration.seconds(1));
      yield* after(periodicInterval);
      const shots = yield* saved;
      assert.deepStrictEqual(
        shots.map((s) => [s.name, s.info.entities]),
        [
          ["screenshot-1", ["PERSON"]],
          ["screenshot-2", ["PERSON"]],
        ],
      );
      // The raw capture, never the session folder, is what gets redacted.
      assert.deepStrictEqual(yield* Ref.get(yield* RedactorLog), [
        "/tmp/raw-1.png",
        "/tmp/raw-2.png",
      ]);
    }).pipe(Effect.provide(kladd())),
  );

  it.effect("shows the student nothing", () =>
    Effect.gen(function* () {
      yield* (yield* Sessions).start("manual");
      const before = yield* Ref.get(yield* OverlayWindowsLog);
      yield* after(periodicInterval);
      assert.strictEqual((yield* saved).length, 1);
      assert.deepStrictEqual(yield* Ref.get(yield* OverlayWindowsLog), before);
      const tray = yield* Stream.runHead((yield* Screenshots).changes);
      assert.deepStrictEqual(
        Option.map(tray, (t) => [t.flying, t.attached.length]),
        Option.some([null, 0]),
      );
    }).pipe(Effect.provide(kladd())),
  );

  it.effect("takes none while paused, and goes on after resume", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      yield* sessions.pause;
      yield* after(periodicInterval);
      assert.deepStrictEqual(yield* saved, []);
      yield* sessions.resume;
      yield* after(periodicInterval);
      assert.strictEqual((yield* saved).length, 1);
    }).pipe(Effect.provide(kladd())),
  );

  it.effect("drops a screenshot that could not be redacted, warns, and the session goes on", () => {
    const levels: Array<string> = [];
    return Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      yield* after(periodicInterval);
      assert.deepStrictEqual(yield* saved, []);
      assert.include(levels, "Warn");
      assert.isTrue(Option.isSome(yield* sessions.current));
    }).pipe(
      Effect.provide(
        kladd(RedactorTest(new RedactionFailed({ reason: "no python" }))).pipe(
          Layer.provide(loggingLevels(levels)),
        ),
      ),
    );
  });

  it.effect(
    "skips one while the screen is private, such as a locked Mac, without a warning",
    () => {
      const levels: Array<string> = [];
      return Effect.gen(function* () {
        yield* (yield* Sessions).start("manual");
        yield* after(periodicInterval);
        assert.deepStrictEqual(yield* saved, []);
        assert.deepStrictEqual(yield* Ref.get(yield* RedactorLog), []);
        assert.notInclude(levels, "Warn");
      }).pipe(
        Effect.provide(
          kladd(undefined, undefined, ScreenCaptureTest.screenPrivate).pipe(
            Layer.provide(loggingLevels(levels)),
          ),
        ),
      );
    },
  );

  it.effect("takes none without an active session", () =>
    Effect.gen(function* () {
      yield* (yield* PeriodicScreenshots).take;
      yield* after(periodicInterval);
      assert.deepStrictEqual(yield* Ref.get(yield* RedactorLog), []);
    }).pipe(Effect.provide(kladd())),
  );
  it.effect("keeps the app, never the window title or selection, which nothing redacts", () =>
    Effect.gen(function* () {
      yield* (yield* Sessions).start("manual");
      yield* after(periodicInterval);
      const [shot] = yield* saved;
      assert.deepStrictEqual(shot?.info.focus, {
        ...emptyFocus,
        app: { name: "Mail", bundleId: "com.apple.mail" },
      });
    }).pipe(
      Effect.provide(
        kladd(
          undefined,
          FocusTrackerTest({
            ...emptyFocus,
            app: { name: "Mail", bundleId: "com.apple.mail" },
            title: "Inbox — kari.nordmann@example.com",
            selection: [{ id: null, text: "Kari Nordmann" }],
          }),
        ),
      ),
    ),
  );

  it.effect("goes on after a storage failure, such as a full disk", () =>
    Effect.gen(function* () {
      yield* (yield* Sessions).start("manual");
      yield* after(periodicInterval);
      assert.deepStrictEqual(yield* saved, []);
      yield* after(periodicInterval);
      assert.strictEqual((yield* saved).length, 1);
    }).pipe(
      Effect.provide(
        Effect.gen(function* () {
          const calls = yield* Ref.make(0);
          return kladd(
            RedactorTest(
              Effect.flatMap(
                Ref.getAndUpdate(calls, (n) => n + 1),
                (n) =>
                  n === 0 ? Effect.die("ENOSPC") : Effect.succeed({ text: "", entities: [] }),
              ),
            ),
          );
        }).pipe(Layer.unwrap),
      ),
    ),
  );
});
