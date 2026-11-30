import { assert, describe, it } from "@effect/vitest";
import {
  ScreenCaptureFailed,
  ScreenshotId,
  type ScreenshotInfo,
  Session,
  SessionId,
  SummaryFailed,
  isPaused,
  sessionState,
} from "@kladd/domain";
import { DateTime, Effect, Exit, Fiber, Layer, Option, Ref, Scope, Stream } from "effect";
import { TestClock } from "effect/testing";
import { LoggingOverlay } from "../logging/LoggingOverlay";
import type { ScreenCapture } from "../ports/ScreenCapture";
import { SessionStore } from "../ports/SessionStore";
import { Screenshots } from "../screenshot/Screenshots";
import {
  AppAdaptersTest,
  ClipCaptureTest,
  FocusTrackerLog,
  FocusTrackerTest,
  IdsTest,
  OverlayWindowsLog,
  OverlayWindowsTest,
  ScreenCaptureTest,
  SessionCaptureLog,
  SessionCaptureTest,
  SessionStoreTest,
  SummaryAgentLog,
  SummaryAgentTest,
  TranscriberLog,
  TranscriberTest,
  VideoFramesTest,
} from "../testing";
import { Clips } from "./Clips";
import { Sessions } from "./Sessions";
import { whileSessionActive } from "./whileSessionActive";

const kladd = (
  options: {
    readonly capture?: Layer.Layer<ScreenCapture>;
    readonly focus?: ReturnType<typeof FocusTrackerTest>;
    readonly session?: ReturnType<typeof SessionCaptureTest>;
    /** What earlier launches left in the store, oldest first, and their screenshots. */
    readonly stored?: ReadonlyArray<Session>;
    readonly screenshots?: ReadonlyArray<ScreenshotInfo>;
    readonly summary?: ReturnType<typeof SummaryAgentTest>;
    /** The `summary.md` the store reports for each session id. */
    readonly summaries?: Readonly<Record<string, string>>;
    readonly clips?: Parameters<typeof SessionStoreTest>[3];
    /** How long each media file plays. */
    readonly durations?: Readonly<Record<string, number>>;
  } = {},
) =>
  Sessions.layer.pipe(
    Layer.provide(LoggingOverlay.layer),
    Layer.provideMerge(Layer.mergeAll(Clips.layer, Screenshots.layer)),
    Layer.provideMerge(
      Layer.mergeAll(
        options.capture ?? ScreenCaptureTest.granted,
        IdsTest,
        options.focus ?? FocusTrackerTest(),
        AppAdaptersTest(),
        OverlayWindowsTest,
        options.session ?? SessionCaptureTest(),
        TranscriberTest(),
        options.summary ?? SummaryAgentTest(),
        ClipCaptureTest(),
        VideoFramesTest(options.durations),
        SessionStoreTest(options.stored, options.screenshots, options.summaries, options.clips),
      ),
    ),
  );

const broken = new ScreenCaptureFailed({ reason: "helper crashed" });

const notInstalled = new SummaryFailed({
  failure: "not-installed",
  reason: "Claude Code is not installed",
});

const summaryNow = Effect.gen(function* () {
  return Option.getOrNull(yield* Stream.runHead((yield* Sessions).summary));
});

/** Accessibility is missing, and the user leaves its prompt open. */
const promptLeftOpen = FocusTrackerTest(undefined, {
  before: "denied",
  after: "denied",
  answer: Effect.never,
});

const shownWindows = Effect.gen(function* () {
  return (yield* Ref.get(yield* OverlayWindowsLog)).map((s) => (s.hidden ? `-${s.kind}` : s.kind));
});

const state = Effect.gen(function* () {
  return Option.map(yield* (yield* Sessions).current, sessionState);
});

const stored = (id: string, fields: Partial<Session> = {}) =>
  new Session({
    id: SessionId.make(id),
    mode: "manual",
    startedAt: DateTime.makeUnsafe(0),
    endedAt: null,
    loggedAt: null,
    pauses: [],
    ...fields,
  });

/** One screenshot into the active session, so it isn't discarded when it ends. */
const shoot = Effect.gen(function* () {
  yield* (yield* Screenshots).take;
});

/** A screenshot an earlier launch saved in session `id`, at its start. */
const shotIn = (id: string): ScreenshotInfo => ({
  id: ScreenshotId.make("00000000-0000-7000-8000-0000000000aa"),
  session: SessionId.make(id),
  takenAt: DateTime.makeUnsafe(0),
  display: { x: 0, y: 0, width: 1440, height: 900 },
  focus: null,
});

describe("Sessions", () => {
  it.effect("start opens an active session and captures into its folder in its mode", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      const session = yield* sessions.start("manual");
      assert.strictEqual(session.id, "session-1");
      assert.strictEqual(session.mode, "manual");
      assert.deepStrictEqual(yield* sessions.current, Option.some(session));
      const log = yield* Ref.get(yield* SessionCaptureLog);
      assert.deepStrictEqual(log.started, ["/sessions/session-1"]);
      assert.deepStrictEqual(log.modes, ["manual"]);
    }).pipe(Effect.provide(kladd())),
  );

  it.effect("start fails with SessionAlreadyOpen while a session is active or being logged", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      assert.strictEqual((yield* Effect.flip(sessions.start("manual")))._tag, "SessionAlreadyOpen");
      yield* shoot;
      yield* sessions.end;
      assert.strictEqual((yield* Effect.flip(sessions.start("manual")))._tag, "SessionAlreadyOpen");
    }).pipe(Effect.provide(kladd())),
  );

  it.effect("start fails and opens nothing when screen capture is denied", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      const error = yield* Effect.flip(sessions.start("manual"));
      assert.strictEqual(error._tag, "ScreenCapturePermissionDenied");
      assert.isTrue(Option.isNone(yield* sessions.current));
    }).pipe(Effect.provide(kladd({ capture: ScreenCaptureTest.denied }))),
  );

  it.effect("start asks for Accessibility in the background, without waiting for it", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      assert.isTrue(Option.isSome(yield* sessions.current));
      yield* Effect.yieldNow;
      assert.strictEqual((yield* Ref.get(yield* FocusTrackerLog)).permissionRequests, 1);
    }).pipe(Effect.provide(kladd({ focus: promptLeftOpen }))),
  );

  it.effect("start shows one Accessibility prompt at a time", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      yield* Effect.yieldNow;
      yield* shoot;
      yield* sessions.end;
      yield* sessions.finishLogging;
      yield* sessions.start("manual");
      yield* Effect.yieldNow;
      assert.strictEqual((yield* Ref.get(yield* FocusTrackerLog)).permissionRequests, 1);
    }).pipe(Effect.provide(kladd({ focus: promptLeftOpen }))),
  );

  it.effect("end stops the capture, saves the end and opens the logging overlay", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      yield* shoot;
      yield* TestClock.adjust("30 minutes");
      const ended = Option.getOrThrow(yield* sessions.end);
      assert.deepStrictEqual(ended.endedAt, DateTime.makeUnsafe(30 * 60 * 1000));
      assert.deepStrictEqual(yield* state, Option.some("ended"));
      assert.strictEqual((yield* Ref.get(yield* SessionCaptureLog)).stopped, 1);
      const [saved] = yield* (yield* SessionStore).list;
      assert.deepStrictEqual(saved?.session, ended);
      assert.deepStrictEqual(yield* shownWindows, ["logging"]);
    }).pipe(Effect.provide(kladd())),
  );

  it.effect("end summarizes the folder once its overview is written", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      const store = yield* SessionStore;
      // Let launch's check for unfinished folders run first, as it does in Kladd.
      yield* TestClock.adjust("1 second");
      yield* sessions.start("manual");
      yield* shoot;
      yield* sessions.end;
      yield* TestClock.adjust("1 second");
      const [saved] = yield* store.list;
      assert.isTrue(yield* store.finished(saved?.folder ?? ""));
      assert.deepStrictEqual(yield* Ref.get(yield* SummaryAgentLog), ["/sessions/session-1"]);
    }).pipe(Effect.provide(kladd())),
  );

  it.effect("a logged session left unfinished gets its overview at launch, but no summary", () =>
    Effect.gen(function* () {
      yield* TestClock.adjust("1 second");
      assert.isTrue(yield* (yield* SessionStore).finished("/sessions/old"));
      assert.deepStrictEqual(yield* Ref.get(yield* SummaryAgentLog), []);
    }).pipe(
      Effect.provide(
        kladd({
          stored: [
            stored("old", {
              endedAt: DateTime.makeUnsafe(1000),
              loggedAt: DateTime.makeUnsafe(2000),
            }),
          ],
        }),
      ),
    ),
  );

  it.effect("an ended session left unfinished keeps the summary.md it has: no agent runs", () =>
    Effect.gen(function* () {
      yield* TestClock.adjust("1 second");
      assert.isTrue(yield* (yield* SessionStore).finished("/sessions/old"));
      assert.deepStrictEqual(yield* Ref.get(yield* SummaryAgentLog), []);
    }).pipe(
      Effect.provide(
        kladd({
          stored: [stored("old", { endedAt: DateTime.makeUnsafe(1000) })],
          summaries: { old: "# Økt" },
        }),
      ),
    ),
  );

  it.effect("a failed summary still leaves the session ended and its overview written", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      const store = yield* SessionStore;
      yield* sessions.start("manual");
      yield* shoot;
      yield* sessions.end;
      yield* TestClock.adjust("1 second");
      const [saved] = yield* store.list;
      assert.isTrue(yield* store.finished(saved?.folder ?? ""));
      assert.deepStrictEqual(yield* state, Option.some("ended"));
    }).pipe(
      Effect.provide(
        kladd({
          summary: SummaryAgentTest(notInstalled),
        }),
      ),
    ),
  );

  it.effect(
    "the summary is being written once the session ends, then written from summary.md",
    () =>
      Effect.gen(function* () {
        const sessions = yield* Sessions;
        assert.isNull(Option.getOrNull(yield* Stream.runHead(sessions.summary)));
        yield* sessions.start("manual");
        yield* shoot;
        yield* sessions.end;
        yield* TestClock.adjust("1 second");
        assert.deepStrictEqual(Option.getOrNull(yield* Stream.runHead(sessions.summary)), {
          _tag: "Written",
          text: "# Økt",
        });
        yield* sessions.finishLogging;
        assert.isNull(Option.getOrNull(yield* Stream.runHead(sessions.summary)));
      }).pipe(Effect.provide(kladd({ summaries: { "session-1": "# Økt" } }))),
  );

  it.effect("an ended session left unfinished shows the summary.md it already has at launch", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(Option.getOrNull(yield* Stream.runHead((yield* Sessions).summary)), {
        _tag: "Written",
        text: "# Økt",
      });
    }).pipe(
      Effect.provide(
        kladd({
          stored: [stored("old", { endedAt: DateTime.makeUnsafe(1000) })],
          summaries: { old: "# Økt" },
        }),
      ),
    ),
  );

  it.effect("a failed summary says why, with the agent's own reason", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      yield* shoot;
      yield* sessions.end;
      yield* TestClock.adjust("1 second");
      assert.deepStrictEqual(yield* summaryNow, {
        _tag: "Failed",
        cause: "not-installed",
        reason: "Claude Code is not installed",
      });
    }).pipe(Effect.provide(kladd({ summary: SummaryAgentTest(notInstalled) }))),
  );

  it.effect("the summary shows the agent's steps as it writes", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      const seen = yield* sessions.summary.pipe(
        Stream.takeUntil((status) => status?._tag === "Failed"),
        Stream.runCollect,
        Effect.forkChild,
      );
      yield* TestClock.adjust("1 second");
      yield* sessions.start("manual");
      yield* shoot;
      yield* sessions.end;
      yield* TestClock.adjust("1 second");
      assert.deepStrictEqual((yield* Fiber.join(seen)).slice(1, -1), [
        { _tag: "Writing", steps: [] },
        { _tag: "Writing", steps: [{ _tag: "Read" }] },
        { _tag: "Writing", steps: [{ _tag: "Read" }, { _tag: "Screenshots", count: 1 }] },
        { _tag: "Writing", steps: [{ _tag: "Read" }, { _tag: "Screenshots", count: 2 }] },
      ]);
    }).pipe(
      Effect.provide(
        kladd({
          summary: SummaryAgentTest(notInstalled, [
            { kind: "read", path: "overview.md" },
            { kind: "read", path: "session.json" },
            { kind: "read", path: "screenshots/a.png" },
            { kind: "read", path: "screenshots/b.png" },
          ]),
        }),
      ),
    ),
  );

  it.effect("retrySummary writes a failed summary again, and shows it being written", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      yield* shoot;
      yield* sessions.end;
      yield* TestClock.adjust("1 second");
      const asked = Effect.map(
        Effect.flatMap(SummaryAgentLog, Ref.get),
        (folders) => folders.length,
      );
      const before = yield* asked;
      yield* sessions.retrySummary;
      assert.deepStrictEqual(yield* summaryNow, { _tag: "Writing", steps: [] });
      yield* TestClock.adjust("1 second");
      assert.strictEqual((yield* summaryNow)?._tag, "Failed");
      assert.strictEqual(yield* asked, before + 1);
    }).pipe(Effect.provide(kladd({ summary: SummaryAgentTest(notInstalled) }))),
  );

  it.effect("retrySummary does nothing unless the summary failed", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.retrySummary;
      assert.isNull(yield* summaryNow);
      yield* sessions.start("manual");
      yield* shoot;
      yield* sessions.end;
      yield* TestClock.adjust("1 second");
      yield* sessions.retrySummary;
      yield* TestClock.adjust("1 second");
      assert.deepStrictEqual(yield* summaryNow, { _tag: "Written", text: "# Økt" });
      assert.deepStrictEqual(yield* Ref.get(yield* SummaryAgentLog), []);
    }).pipe(Effect.provide(kladd({ summaries: { "session-1": "# Økt" } }))),
  );

  it.effect("finishLogging marks the session logged, closes the overlay and allows a new one", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      yield* shoot;
      yield* sessions.end;
      const logged = yield* sessions.finishLogging;
      assert.strictEqual(sessionState(logged), "logged");
      assert.isTrue(Option.isNone(yield* sessions.current));
      assert.deepStrictEqual(yield* shownWindows, ["logging", "-logging"]);
      const next = yield* sessions.start("manual");
      assert.strictEqual(next.id, "session-2");
    }).pipe(Effect.provide(kladd())),
  );

  it.effect("end and finishLogging fail when there is nothing to end or log", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      assert.strictEqual((yield* Effect.flip(sessions.end))._tag, "NoActiveSession");
      assert.strictEqual((yield* Effect.flip(sessions.finishLogging))._tag, "NoEndedSession");
      yield* sessions.start("manual");
      assert.strictEqual((yield* Effect.flip(sessions.finishLogging))._tag, "NoEndedSession");
    }).pipe(Effect.provide(kladd())),
  );

  it.effect("concurrent starts open one session", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      const results = yield* Effect.all([sessions.start("manual"), sessions.start("manual")], {
        concurrency: "unbounded",
        mode: "result",
      });
      assert.deepStrictEqual(
        results.map((result) => result._tag),
        ["Success", "Failure"],
      );
    }).pipe(Effect.provide(kladd({ capture: ScreenCaptureTest.slow }))),
  );

  it.effect("overlapping ends end the session once", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      const ends = yield* Effect.all([sessions.end, sessions.end], {
        concurrency: "unbounded",
        mode: "result",
      });
      assert.deepStrictEqual(
        ends.map((result) => result._tag),
        ["Success", "Failure"],
      );
    }).pipe(Effect.provide(kladd({ capture: ScreenCaptureTest.slow }))),
  );

  it.effect("start fails and leaves no session behind when the capture can't start", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      assert.strictEqual(
        (yield* Effect.flip(sessions.start("manual")))._tag,
        "ScreenCaptureFailed",
      );
      assert.isTrue(Option.isNone(yield* sessions.current));
      assert.deepStrictEqual(yield* (yield* SessionStore).list, []);
      // The next start gets a new session instead of SessionAlreadyOpen.
      assert.strictEqual(
        (yield* Effect.flip(sessions.start("manual")))._tag,
        "ScreenCaptureFailed",
      );
    }).pipe(Effect.provide(kladd({ session: SessionCaptureTest({ start: broken }) }))),
  );

  it.effect("end still ends and opens the logging overlay when the capture fails to stop", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      yield* shoot;
      yield* sessions.end;
      assert.deepStrictEqual(yield* state, Option.some("ended"));
      assert.deepStrictEqual(yield* shownWindows, ["logging"]);
    }).pipe(Effect.provide(kladd({ session: SessionCaptureTest({ stop: broken }) }))),
  );

  it.effect("a session that ends holding nothing is discarded: no folder, no logging mode", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      assert.isTrue(Option.isNone(yield* sessions.end));
      assert.isTrue(Option.isNone(yield* sessions.current));
      assert.deepStrictEqual(yield* (yield* SessionStore).list, []);
      assert.deepStrictEqual(yield* shownWindows, []);
      assert.strictEqual((yield* Ref.get(yield* SessionCaptureLog)).stopped, 1);
      assert.strictEqual((yield* sessions.start("manual")).id, "session-2");
    }).pipe(Effect.provide(kladd())),
  );

  it.effect("a clip alone is enough to keep a session", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      yield* Effect.andThen((yield* Clips).toggle, (yield* Clips).toggle);
      yield* sessions.end;
      assert.deepStrictEqual(yield* state, Option.some("ended"));
    }).pipe(Effect.provide(kladd())),
  );

  it.effect("a session that ends by itself holding nothing is discarded too", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      yield* TestClock.adjust("8 hours");
      assert.isTrue(Option.isNone(yield* sessions.current));
      assert.deepStrictEqual(yield* (yield* SessionStore).list, []);
    }).pipe(Effect.provide(kladd())),
  );

  it.effect("a session ends by itself 8 hours after its start, without the overlay", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      yield* shoot;
      yield* TestClock.adjust("479 minutes");
      assert.deepStrictEqual(yield* state, Option.some("active"));
      yield* TestClock.adjust("1 minute");
      const ended = Option.getOrThrow(yield* sessions.current);
      assert.deepStrictEqual(ended.endedAt, DateTime.makeUnsafe(8 * 3600 * 1000));
      assert.deepStrictEqual(yield* shownWindows, []);
      assert.strictEqual((yield* Ref.get(yield* SessionCaptureLog)).stopped, 1);
    }).pipe(Effect.provide(kladd())),
  );

  it.effect("a capture late in the session keeps it open until an hour after it", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      yield* TestClock.adjust("450 minutes");
      yield* (yield* Screenshots).take;
      yield* TestClock.adjust("59 minutes");
      assert.deepStrictEqual(yield* state, Option.some("active"));
      yield* TestClock.adjust("1 minute");
      const ended = Option.getOrThrow(yield* sessions.current);
      assert.deepStrictEqual(ended.endedAt, DateTime.makeUnsafe(8.5 * 3600 * 1000));
    }).pipe(Effect.provide(kladd())),
  );

  it.effect("pause finishes the clip and takes nothing until resume, which captures again", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      const clips = yield* Clips;
      const store = yield* SessionStore;
      yield* sessions.start("manual");
      yield* clips.toggle;
      yield* TestClock.adjust("1 minute");
      const paused = yield* sessions.pause;
      assert.isTrue(isPaused(paused));
      assert.deepStrictEqual(yield* sessions.current, Option.some(paused));
      assert.deepStrictEqual((yield* store.list)[0]?.session, paused);
      const read = yield* store.read("/sessions/session-1");
      assert.isNotNull(read.clips[0]?.info.stoppedAt);
      assert.deepStrictEqual(Option.flatten(yield* Stream.runHead(clips.changes)), Option.none());
      yield* clips.toggle;
      yield* shoot;
      const whilePaused = yield* store.read("/sessions/session-1");
      assert.strictEqual(whilePaused.clips.length, 1);
      assert.strictEqual(whilePaused.screenshots.length, 0);
      // Pausing again changes nothing.
      assert.deepStrictEqual(yield* sessions.pause, paused);

      yield* TestClock.adjust("1 minute");
      const resumed = yield* sessions.resume;
      assert.isFalse(isPaused(resumed));
      yield* shoot;
      assert.strictEqual((yield* store.read("/sessions/session-1")).screenshots.length, 1);
    }).pipe(Effect.provide(kladd())),
  );

  it.effect("pause and resume fail without an active session", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      assert.strictEqual((yield* Effect.flip(sessions.pause))._tag, "NoActiveSession");
      assert.strictEqual((yield* Effect.flip(sessions.resume))._tag, "NoActiveSession");
    }).pipe(Effect.provide(kladd())),
  );

  it.effect("a paused session ends like an active one, its pause ended with it", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      yield* shoot;
      yield* sessions.pause;
      yield* TestClock.adjust("10 minutes");
      const ended = Option.getOrThrow(yield* sessions.end);
      assert.deepStrictEqual(yield* state, Option.some("ended"));
      assert.isFalse(isPaused(ended));
      assert.deepStrictEqual(ended.pauses, [
        { startedAt: DateTime.makeUnsafe(0), endedAt: DateTime.makeUnsafe(10 * 60 * 1000) },
      ]);
      assert.deepStrictEqual(yield* shownWindows, ["logging"]);
    }).pipe(Effect.provide(kladd())),
  );

  it.effect("a paused session never ends by itself, and paused time moves its end later", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      yield* shoot;
      yield* TestClock.adjust("1 hour");
      yield* sessions.pause;
      yield* TestClock.adjust("12 hours");
      assert.deepStrictEqual(yield* state, Option.some("active"));
      yield* sessions.resume;
      // 1 h before the pause, so 7 h after it.
      yield* TestClock.adjust("419 minutes");
      assert.deepStrictEqual(yield* state, Option.some("active"));
      yield* TestClock.adjust("1 minute");
      const ended = Option.getOrThrow(yield* sessions.current);
      assert.deepStrictEqual(ended.endedAt, DateTime.makeUnsafe(20 * 3600 * 1000));
    }).pipe(Effect.provide(kladd())),
  );

  it.effect("a session paused in the last launch opens paused, taking nothing", () =>
    Effect.gen(function* () {
      yield* TestClock.adjust("20 hours");
      yield* Effect.gen(function* () {
        const sessions = yield* Sessions;
        const current = Option.getOrThrow(yield* sessions.current);
        assert.isTrue(isPaused(current));
        yield* shoot;
        assert.strictEqual(
          (yield* (yield* SessionStore).read("/sessions/left")).screenshots.length,
          1,
        );
        yield* sessions.resume;
        yield* shoot;
        assert.strictEqual(
          (yield* (yield* SessionStore).read("/sessions/left")).screenshots.length,
          2,
        );
      }).pipe(
        Effect.provide(
          kladd({
            stored: [
              stored("left", {
                pauses: [{ startedAt: DateTime.makeUnsafe(60_000), endedAt: null }],
              }),
            ],
            screenshots: [shotIn("left")],
          }),
        ),
      );
    }),
  );

  it.effect("an active manual session from the last launch is resumed", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      assert.deepStrictEqual(yield* state, Option.some("active"));
      const log = yield* Ref.get(yield* SessionCaptureLog);
      assert.deepStrictEqual(log.started, ["/sessions/left"]);
      // It still ends by itself.
      yield* TestClock.adjust("8 hours");
      assert.deepStrictEqual(yield* state, Option.some("ended"));
      yield* sessions.finishLogging;
    }).pipe(Effect.provide(kladd({ stored: [stored("left")], screenshots: [shotIn("left")] }))),
  );

  it.effect("a session past its end at launch ends then, at its end, in logging mode", () =>
    Effect.gen(function* () {
      yield* TestClock.adjust("20 hours");
      yield* Effect.gen(function* () {
        const ended = Option.getOrThrow(yield* (yield* Sessions).current);
        assert.deepStrictEqual(ended.endedAt, DateTime.makeUnsafe(8 * 3600 * 1000));
        assert.deepStrictEqual((yield* Ref.get(yield* SessionCaptureLog)).started, []);
        assert.deepStrictEqual(yield* shownWindows, []);
      }).pipe(Effect.provide(kladd({ stored: [stored("left")], screenshots: [shotIn("left")] })));
    }),
  );

  it.effect("an empty session past its end at launch is discarded", () =>
    Effect.gen(function* () {
      yield* TestClock.adjust("20 hours");
      yield* Effect.gen(function* () {
        assert.isTrue(Option.isNone(yield* (yield* Sessions).current));
        assert.deepStrictEqual(yield* (yield* SessionStore).list, []);
      }).pipe(Effect.provide(kladd({ stored: [stored("left")] })));
    }),
  );

  it.effect(
    "a clip a crash cut off is kept, stopped where its video ends, and the session resumes",
    () =>
      Effect.gen(function* () {
        assert.deepStrictEqual(yield* state, Option.some("active"));
        const { clips } = yield* (yield* SessionStore).read("/sessions/left");
        assert.deepStrictEqual(
          clips.map((clip) => [clip.name, clip.info.stoppedAt]),
          [["001", DateTime.makeUnsafe(60_000 + 754_500)]],
        );
        // The next clip takes the next name.
        yield* Effect.andThen((yield* Clips).toggle, (yield* Clips).toggle);
        const after = yield* (yield* SessionStore).read("/sessions/left");
        assert.deepStrictEqual(
          after.clips.map((clip) => clip.name),
          ["001", "002"],
        );
      }).pipe(
        Effect.provide(
          kladd({
            stored: [stored("left")],
            clips: [
              {
                session: SessionId.make("left"),
                info: { startedAt: DateTime.makeUnsafe(60_000), stoppedAt: null, language: null },
                media: ["video", "audio"],
              },
            ],
            durations: {
              "/sessions/left/clips/001/screen.mp4": 754.5,
              "/sessions/left/clips/001/audio.m4a": 755.1,
            },
          }),
        ),
      ),
  );

  it.effect("a cut-off clip whose video doesn't play stops where its sound ends", () =>
    Effect.gen(function* () {
      const { clips } = yield* (yield* SessionStore).read("/sessions/left");
      assert.deepStrictEqual(
        clips.map((clip) => clip.info.stoppedAt),
        [DateTime.makeUnsafe(12_000)],
      );
    }).pipe(
      Effect.provide(
        kladd({
          stored: [stored("left")],
          clips: [
            {
              session: SessionId.make("left"),
              info: { startedAt: DateTime.makeUnsafe(0), stoppedAt: null, language: null },
              media: ["video", "audio"],
            },
          ],
          durations: { "/sessions/left/clips/001/audio.m4a": 12 },
        }),
      ),
    ),
  );

  it.effect(
    "a cut-off clip that recorded nothing is removed; one whose files don't play is kept",
    () =>
      Effect.gen(function* () {
        const { clips } = yield* (yield* SessionStore).read("/sessions/left");
        assert.deepStrictEqual(
          clips.map((clip) => [clip.name, clip.info.stoppedAt]),
          [["001", null]],
        );
      }).pipe(
        Effect.provide(
          kladd({
            stored: [stored("left")],
            clips: [
              {
                session: SessionId.make("left"),
                info: { startedAt: DateTime.makeUnsafe(0), stoppedAt: null, language: null },
                media: ["video"],
              },
              {
                session: SessionId.make("left"),
                info: { startedAt: DateTime.makeUnsafe(5000), stoppedAt: null, language: null },
                media: [],
              },
            ],
          }),
        ),
      ),
  );

  it.effect("a crash-cut clip in a session past its end is recovered before the session ends", () =>
    Effect.gen(function* () {
      yield* TestClock.adjust("20 hours");
      yield* Effect.gen(function* () {
        const ended = Option.getOrThrow(yield* (yield* Sessions).current);
        // Auto end counts from the clip's recovered stop, 7 h + 30 min, an hour after it.
        assert.deepStrictEqual(ended.endedAt, DateTime.makeUnsafe((7.5 + 1) * 3600 * 1000));
        const input = yield* (yield* SessionStore).read("/sessions/left");
        assert.deepStrictEqual(
          input.clips.map((clip) => clip.info.stoppedAt),
          [DateTime.makeUnsafe(7.5 * 3600 * 1000)],
        );
        yield* Effect.yieldNow;
        assert.deepStrictEqual(yield* Ref.get(yield* SummaryAgentLog), ["/sessions/left"]);
      }).pipe(
        Effect.provide(
          kladd({
            stored: [stored("left")],
            clips: [
              {
                session: SessionId.make("left"),
                info: {
                  startedAt: DateTime.makeUnsafe(7 * 3600 * 1000),
                  stoppedAt: null,
                  language: null,
                },
                media: ["video"],
              },
            ],
            durations: { "/sessions/left/clips/001/screen.mp4": 1800 },
          }),
        ),
      );
    }),
  );

  it.effect("an auto session from the last launch ends instead of resuming", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* state, Option.some("ended"));
      assert.deepStrictEqual((yield* Ref.get(yield* SessionCaptureLog)).started, []);
    }).pipe(
      Effect.provide(
        kladd({ stored: [stored("left", { mode: "auto" })], screenshots: [shotIn("left")] }),
      ),
    ),
  );

  it.effect("a session ended in the last launch opens in logging mode", () =>
    Effect.gen(function* () {
      const ended = stored("left", { endedAt: DateTime.makeUnsafe(1000) });
      assert.deepStrictEqual(yield* (yield* Sessions).current, Option.some(ended));
    }).pipe(
      Effect.provide(
        kladd({
          stored: [
            stored("older", {
              endedAt: DateTime.makeUnsafe(10),
              loggedAt: DateTime.makeUnsafe(20),
            }),
            stored("left", { endedAt: DateTime.makeUnsafe(1000) }),
          ],
        }),
      ),
    ),
  );

  it.effect("past lists the sessions that are not active, newest first, with their captures", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      yield* sessions.start("manual");
      yield* (yield* Screenshots).take;
      yield* Effect.andThen((yield* Clips).toggle, (yield* Clips).toggle);
      yield* sessions.end;
      const past = Option.getOrThrow(yield* Stream.runHead(sessions.past));
      assert.deepStrictEqual(
        past.map((p) => [p.session.id, p.screenshots.length, p.clips]),
        [
          ["session-1", 1, 1],
          ["older", 0, 0],
        ],
      );
    }).pipe(
      Effect.provide(
        kladd({
          stored: [
            stored("older", { endedAt: DateTime.makeUnsafe(1), loggedAt: DateTime.makeUnsafe(2) }),
          ],
        }),
      ),
    ),
  );

  it.effect("prepares transcription in the background when it starts", () =>
    Effect.gen(function* () {
      yield* Sessions;
      yield* Effect.yieldNow;
      assert.strictEqual((yield* Ref.get(yield* TranscriberLog)).prepared, 1);
    }).pipe(Effect.provide(kladd())),
  );
});

describe("whileSessionActive", () => {
  const settle = Effect.gen(function* () {
    for (let i = 0; i < 20; i++) yield* Effect.yieldNow;
  });

  it.effect(
    "holds its effect only while a session is active, and lets go when its scope closes",
    () =>
      Effect.gen(function* () {
        const sessions = yield* Sessions;
        const log = yield* Ref.make<ReadonlyArray<string>>([]);
        const note = (entry: string) => Ref.update(log, (all) => [...all, entry]);
        const scope = yield* Scope.make();
        yield* whileSessionActive(Effect.acquireRelease(note("held"), () => note("released"))).pipe(
          Scope.provide(scope),
        );
        yield* settle;
        assert.deepStrictEqual(yield* Ref.get(log), []);

        yield* sessions.start("manual");
        yield* settle;
        assert.deepStrictEqual(yield* Ref.get(log), ["held"]);

        // Ended and waiting for its log: no longer active.
        yield* shoot;
        yield* sessions.end;
        yield* settle;
        assert.deepStrictEqual(yield* Ref.get(log), ["held", "released"]);

        yield* sessions.finishLogging;
        yield* sessions.start("manual");
        yield* settle;
        // Discarded, as it held nothing.
        yield* sessions.end;
        yield* settle;
        yield* sessions.start("manual");
        yield* settle;
        yield* Scope.close(scope, Exit.void);
        assert.deepStrictEqual(yield* Ref.get(log), [
          "held",
          "released",
          "held",
          "released",
          "held",
          "released",
        ]);
      }).pipe(Effect.provide(kladd())),
  );
});
