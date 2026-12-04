/**
 * Test doubles for every port in ../ports. Use these instead of writing mocks in a test.
 * Adding a port? Add its test layer here in the same PR.
 */
import {
  type AccessibilityPermission,
  type AgentActivity,
  type CaptureMode,
  type ClipInfo,
  type CodingAgentFailed,
  clipName,
  clipsFolder,
  FocusTrackingFailed,
  type OcrWord,
  type OverviewPeriodic,
  type Redaction,
  type RedactionFailed,
  TextRecognitionFailed,
  periodicFiles,
  periodicName,
  sessionFiles,
  type ScreenCaptureFailed,
  type ScreenshotInfo,
  type SummaryFailed,
  type TranscriptionFailed,
  clipFiles,
  VideoFrameFailed,
  ScreenCapturePermissionDenied,
  ScreenPrivate,
  ScreenshotId,
  type ScreenCapturePermission,
  type Session,
  SessionId,
  emptyFocus,
  emptyInk,
  type InkFrame,
  makeAppAdapter,
  sessionInfo,
  type AppAdapter,
  type FocusSnapshot,
  type Rect,
  type WindowKind,
} from "@kladd/domain";
import { Context, Effect, Layer, Option, Ref, Stream, SubscriptionRef } from "effect";
import { AppAdapters } from "../ports/AppAdapters";
import { ClipCapture } from "../ports/ClipCapture";
import { type AgentPrompt, CodingAgents } from "../ports/CodingAgents";
import { FocusTracker } from "../ports/FocusTracker";
import { Ids } from "../ports/Ids";
import { InkCanvas } from "../ports/InkCanvas";
import { OverlayWindows } from "../ports/OverlayWindows";
import { Redactor } from "../ports/Redactor";
import { ScreenCapture } from "../ports/ScreenCapture";
import { SessionCapture } from "../ports/SessionCapture";
import { SessionStore } from "../ports/SessionStore";
import { SummaryAgent } from "../ports/SummaryAgent";
import { TextRecognizer } from "../ports/TextRecognizer";
import { Transcriber } from "../ports/Transcriber";
import { VideoFrames } from "../ports/VideoFrames";

const screenCaptureTest = (
  permission: ScreenCapturePermission,
  afterRequest: ScreenCapturePermission,
  /** Runs before every permission check: Effect.yieldNow lets concurrent calls interleave. */
  pause: Effect.Effect<void> = Effect.void,
  /** Whether unattended screenshots fail with ScreenPrivate, as on a locked Mac. */
  screenPrivate = false,
) =>
  Layer.effect(
    ScreenCapture,
    Effect.gen(function* () {
      const current = yield* Ref.make(permission);
      const capture = Effect.flatMap(Ref.get(current), (now) =>
        now === "granted" ? Effect.void : Effect.fail(new ScreenCapturePermissionDenied({})),
      );
      return ScreenCapture.of({
        permission: Effect.andThen(pause, Ref.get(current)),
        requestPermission: Ref.set(current, afterRequest).pipe(Effect.as(afterRequest)),
        screenshot: () => capture,
        unattendedScreenshot: () => (screenPrivate ? Effect.fail(new ScreenPrivate({})) : capture),
        recordVideo: () => Effect.as(capture, { stop: Effect.void }),
      });
    }),
  );

/** Screenshots and video succeed only while permission is granted. */
export const ScreenCaptureTest = {
  granted: screenCaptureTest("granted", "granted"),
  /** Like granted, but the permission check yields first, so concurrent calls interleave. */
  slow: screenCaptureTest("granted", "granted", Effect.yieldNow),
  /** Denied, and the user does not grant it when asked. */
  denied: screenCaptureTest("denied", "denied"),
  /** Denied until asked; the user grants it. */
  grantedOnRequest: screenCaptureTest("denied", "granted"),
  /** Granted, but asking again would revoke it: shows that a granted permission is not requested. */
  grantedRevokedOnRequest: screenCaptureTest("granted", "denied"),
  /** Granted, but the screen is private: unattended screenshots fail with ScreenPrivate. */
  screenPrivate: screenCaptureTest("granted", "granted", Effect.void, true),
};

/**
 * Writes nothing; starts and stops at once, or after running `start` or `stop`: Effect.sleep for
 * the helper's latency, Effect.never for a start that never reports ready, a failure for one that
 * fails. Runs `annotate` for each Annotate switch.
 */
export const ClipCaptureTest = (
  wait: {
    readonly start?: Effect.Effect<void, ScreenCaptureFailed>;
    readonly stop?: Effect.Effect<void>;
    readonly annotate?: (on: boolean) => Effect.Effect<void>;
  } = {},
) =>
  Layer.succeed(
    ClipCapture,
    ClipCapture.of({
      start: () =>
        Effect.as(wait.start ?? Effect.void, {
          stop: wait.stop ?? Effect.void,
          annotate: wait.annotate ?? (() => Effect.void),
        }),
    }),
  );

/** What SessionCaptureTest saw. Read it with `yield* SessionCaptureLog` in a test. */
export class SessionCaptureLog extends Context.Service<
  SessionCaptureLog,
  Ref.Ref<{
    readonly started: ReadonlyArray<string>;
    readonly modes: ReadonlyArray<CaptureMode>;
    readonly stopped: number;
  }>
>()("kladd/core/testing/SessionCaptureLog") {}

/**
 * Starts and stops at once and writes nothing; logs the folders and modes it started in, and
 * stops, in SessionCaptureLog. Given a `start` or `stop` failure, that step fails with it.
 */
export const SessionCaptureTest = (
  fail: {
    readonly start?: ScreenCaptureFailed;
    readonly stop?: ScreenCaptureFailed;
  } = {},
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const log = yield* Ref.make<{
        started: ReadonlyArray<string>;
        modes: ReadonlyArray<CaptureMode>;
        stopped: number;
      }>({ started: [], modes: [], stopped: 0 });
      const stop = Ref.update(log, (l) => ({ ...l, stopped: l.stopped + 1 })).pipe(
        Effect.andThen(fail.stop ? Effect.fail(fail.stop) : Effect.void),
      );
      const capture = SessionCapture.of({
        start: (dir, mode) =>
          fail.start
            ? Effect.fail(fail.start)
            : Ref.update(log, (l) => ({
                ...l,
                started: [...l.started, dir],
                modes: [...l.modes, mode],
              })).pipe(Effect.as({ stop })),
      });
      return Layer.mergeAll(
        Layer.succeed(SessionCapture, capture),
        Layer.succeed(SessionCaptureLog, log),
      );
    }),
  );

/** Reads `words` from every image; given a TextRecognitionFailed, every call fails with it. */
export const TextRecognizerTest = (words: ReadonlyArray<OcrWord> | TextRecognitionFailed = []) =>
  Layer.succeed(
    TextRecognizer,
    TextRecognizer.of({
      recognize: () =>
        words instanceof TextRecognitionFailed ? Effect.fail(words) : Effect.succeed(words),
    }),
  );

/** What RedactorTest saw: the image of every redact. Read it with `yield* RedactorLog`. */
export class RedactorLog extends Context.Service<RedactorLog, Ref.Ref<ReadonlyArray<string>>>()(
  "kladd/core/testing/RedactorLog",
) {}

/**
 * Writes nothing and returns the words joined by spaces, redacting nothing; given a Redaction,
 * returns it; given a RedactionFailed, every call fails with it; given an Effect, runs it.
 * Logs images in RedactorLog.
 */
export const RedactorTest = (
  result: Redaction | RedactionFailed | Effect.Effect<Redaction> | null = null,
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const log = yield* Ref.make<ReadonlyArray<string>>([]);
      const redactor = Redactor.of({
        redact: (image, words) =>
          Ref.update(log, (seen) => [...seen, image]).pipe(
            Effect.andThen(
              result === null
                ? Effect.succeed({ text: words.map((w) => w.text).join(" "), entities: [] })
                : Effect.isEffect(result)
                  ? result
                  : "_tag" in result
                    ? Effect.fail(result)
                    : Effect.succeed(result),
            ),
          ),
      });
      return Layer.mergeAll(Layer.succeed(Redactor, redactor), Layer.succeed(RedactorLog, log));
    }),
  );

/** What TranscriberTest saw: the audio file of every transcribe. Read it with `yield* TranscriberLog`. */
export class TranscriberLog extends Context.Service<
  TranscriberLog,
  Ref.Ref<{ readonly prepared: number; readonly transcribed: ReadonlyArray<string> }>
>()("kladd/core/testing/TranscriberLog") {}

/**
 * The model is always there; writes no transcript and detects `language` (default "no"). Given a
 * TranscriptionFailed, every transcribe fails with it.
 */
export const TranscriberTest = (language: string | TranscriptionFailed = "no") =>
  Layer.unwrap(
    Effect.gen(function* () {
      const log = yield* Ref.make<{ prepared: number; transcribed: ReadonlyArray<string> }>({
        prepared: 0,
        transcribed: [],
      });
      const transcriber = Transcriber.of({
        prepare: Ref.update(log, (l) => ({ ...l, prepared: l.prepared + 1 })),
        transcribe: (audio) =>
          Ref.update(log, (l) => ({ ...l, transcribed: [...l.transcribed, audio] })).pipe(
            Effect.andThen(
              typeof language === "string" ? Effect.succeed(language) : Effect.fail(language),
            ),
          ),
      });
      return Layer.mergeAll(
        Layer.succeed(Transcriber, transcriber),
        Layer.succeed(TranscriberLog, log),
      );
    }),
  );

/**
 * In-memory store. Starts empty, or with `sessions`, oldest first, their `screenshots` and
 * `clips`. Folders are `/sessions/<id>`, clips `/sessions/<id>/clips/001`, screenshots
 * `/sessions/<id>/screenshots/<id>.png`, periodic screenshots `/sessions/<id>/periodic/screenshot-1`
 * with their raw captures at `/tmp/raw-<n>.png` (a dropped one leaves nothing), with no sound and no live files but a clip's `media`;
 * SessionStoreFile's tests cover reading real ones.
 */
export const SessionStoreTest = (
  sessions: ReadonlyArray<Session> = [],
  screenshots: ReadonlyArray<ScreenshotInfo> = [],
  /** The `summary.md` of each session that has one, by session id. */
  summaries: Readonly<Record<string, string>> = {},
  /** Clips earlier launches left, in order, and which of their media files exist. */
  storedClips: ReadonlyArray<{
    readonly session: SessionId;
    readonly info: ClipInfo;
    readonly media: ReadonlyArray<"video" | "audio">;
  }> = [],
) =>
  Layer.effect(
    SessionStore,
    Effect.gen(function* () {
      const folderOf = (id: string) => `/sessions/${id}`;
      const all = yield* Ref.make(
        new Map<string, Session>(sessions.map((session) => [folderOf(session.id), session])),
      );
      const overviews = yield* Ref.make(new Set<string>());
      const inFolder = (folder: string) => (path: string) => path.startsWith(`${folder}/`);
      const clips = yield* Ref.make(new Map<string, ClipInfo>());
      const media = new Map<string, ReadonlyArray<string>>();
      for (const stored of storedClips) {
        const folder = folderOf(stored.session);
        yield* Ref.update(clips, (now) => {
          const clip = `${folder}/${clipsFolder}/${clipName([...now.keys()].filter(inFolder(folder)).length + 1)}`;
          media.set(
            clip,
            stored.media.map(
              (file) => `${clip}/${file === "video" ? clipFiles.video : clipFiles.audio}`,
            ),
          );
          return new Map(now).set(clip, stored.info);
        });
      }
      const shots = yield* Ref.make(
        new Map<string, ReadonlyArray<ScreenshotInfo>>(
          sessions.map((session) => [
            folderOf(session.id),
            screenshots.filter((shot) => shot.session === session.id),
          ]),
        ),
      );
      const periodic = yield* Ref.make(new Map<string, ReadonlyArray<OverviewPeriodic>>());
      const periodicCount = yield* Ref.make(0);
      const session = (folder: string) =>
        Ref.get(all).pipe(
          Effect.flatMap((saved) => Effect.fromNullishOr(saved.get(folder))),
          Effect.orDie,
        );
      const set = (folder: string, saved: Session) =>
        Ref.update(all, (now) => new Map(now).set(folder, saved));
      return SessionStore.of({
        list: Ref.get(all).pipe(
          Effect.map((saved) =>
            [...saved].map(([folder, session]) => ({ folder, session })).toReversed(),
          ),
        ),
        create: (created) => {
          const folder = folderOf(created.id);
          return Effect.as(set(folder, created), folder);
        },
        update: set,
        remove: (folder) =>
          Ref.update(all, (now) => {
            const left = new Map(now);
            left.delete(folder);
            return left;
          }),
        folder: (id) =>
          Ref.get(all).pipe(
            Effect.map((saved) =>
              Option.some(folderOf(id)).pipe(Option.filter((f) => saved.has(f))),
            ),
          ),
        finished: (folder) => Effect.map(Ref.get(overviews), (written) => written.has(folder)),
        summary: (folder) =>
          Effect.succeed(
            Option.fromNullishOr(summaries[folder.slice(folder.lastIndexOf("/") + 1)]),
          ),
        screenshotFile: (folder, id) => Effect.succeed(`${folder}/screenshots/${id}.png`),
        saveScreenshot: (folder, info) =>
          Ref.update(shots, (now) => new Map(now).set(folder, [...(now.get(folder) ?? []), info])),
        screenshots: (folder) => Effect.map(Ref.get(shots), (now) => now.get(folder) ?? []),
        createPeriodic: Effect.fn("SessionStoreTest.createPeriodic")(function* (folder: string) {
          const n = (yield* Ref.get(periodic)).get(folder)?.length ?? 0;
          const raw = yield* Ref.updateAndGet(periodicCount, (c) => c + 1);
          const shot = `${folder}/${sessionFiles.periodic}/${periodicName(n + 1)}`;
          return {
            folder: shot,
            raw: `/tmp/raw-${raw}.png`,
            image: `${shot}/${periodicFiles.image}`,
          };
        }),
        savePeriodic: (draft, info) =>
          Ref.update(periodic, (now) => {
            const folder = draft.folder.slice(
              0,
              draft.folder.indexOf(`/${sessionFiles.periodic}/`),
            );
            const name = draft.folder.slice(draft.folder.lastIndexOf("/") + 1);
            return new Map(now).set(folder, [...(now.get(folder) ?? []), { name, info }]);
          }),
        dropPeriodic: () => Effect.void,
        createClip: (folder, created) =>
          Ref.modify(clips, (now) => {
            const clip = `${folder}/${clipsFolder}/${clipName([...now.keys()].filter(inFolder(folder)).length + 1)}`;
            return [clip, new Map(now).set(clip, created)];
          }),
        removeClip: (clip) =>
          Ref.update(clips, (now) => {
            const left = new Map(now);
            left.delete(clip);
            return left;
          }),
        updateClip: (clip, update) =>
          Ref.update(clips, (now) => {
            const current = now.get(clip);
            return current === undefined ? now : new Map(now).set(clip, update(current));
          }),
        unstopped: (folder) =>
          Effect.map(Ref.get(clips), (now) =>
            [...now]
              .filter(([clip, info]) => inFolder(folder)(clip) && info.stoppedAt === null)
              .map(([clip, info]) => ({
                folder: clip,
                startedAt: info.startedAt,
                media: media.get(clip) ?? [],
              })),
          ),
        untranscribed: () => Effect.succeed([]),
        read: (folder) =>
          Effect.all({
            saved: session(folder),
            allClips: Ref.get(clips),
            allShots: Ref.get(shots),
            allPeriodic: Ref.get(periodic),
          }).pipe(
            Effect.map(({ saved, allClips, allShots, allPeriodic }) => ({
              session: sessionInfo(saved, "0.0.0-test"),
              events: [],
              screenshots: allShots.get(folder) ?? [],
              clips: [...allClips]
                .filter(([clip]) => inFolder(folder)(clip))
                .map(([clip, info]) => ({
                  name: clip.slice(clip.lastIndexOf("/") + 1),
                  info,
                  sound: false,
                  segments: null,
                  marks: 0,
                })),
              periodic: allPeriodic.get(folder) ?? [],
            })),
          ),
        writeOverview: (folder) => Ref.update(overviews, (written) => new Set(written).add(folder)),
      });
    }),
  );

/**
 * Sessions are "session-1", "session-2", ...; screenshots are UUIDs ending in their number:
 * "00000000-0000-7000-8000-000000000001", ...
 */
export const IdsTest = Layer.effect(
  Ids,
  Effect.gen(function* () {
    const sessions = yield* Ref.make(0);
    const screenshots = yield* Ref.make(0);
    return Ids.of({
      sessionId: Ref.updateAndGet(sessions, (n) => n + 1).pipe(
        Effect.map((n) => SessionId.make(`session-${n}`)),
      ),
      screenshotId: Ref.updateAndGet(screenshots, (n) => n + 1).pipe(
        Effect.map((n) =>
          ScreenshotId.make(`00000000-0000-7000-8000-${String(n).padStart(12, "0")}`),
        ),
      ),
    });
  }),
);

/** What FocusTrackerTest saw. Read it with `yield* FocusTrackerLog` in a test. */
export class FocusTrackerLog extends Context.Service<
  FocusTrackerLog,
  Ref.Ref<{ readonly permissionRequests: number }>
>()("kladd/core/testing/FocusTrackerLog") {}

/**
 * Always reports `snapshot` (default: nothing known, as without Accessibility permission).
 * `permission` is what it reports before and after a request; counts requests in FocusTrackerLog.
 * Given a FocusTrackingFailed, every call fails with it. Given an Effect, `current` runs it.
 * `watch` emits `changes` (default: what `current` reports, then nothing).
 */
export const FocusTrackerTest = (
  snapshot: FocusSnapshot | FocusTrackingFailed | Effect.Effect<FocusSnapshot> = emptyFocus,
  permission: {
    readonly before: AccessibilityPermission;
    readonly after: AccessibilityPermission;
    /** Runs before a request answers: Effect.never for a user who leaves the prompt open. */
    readonly answer?: Effect.Effect<void>;
  } = { before: "granted", after: "granted" },
  changes?: Stream.Stream<FocusSnapshot, FocusTrackingFailed>,
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const log = yield* Ref.make({ permissionRequests: 0 });
      const current = yield* Ref.make(permission.before);
      const failed = snapshot instanceof FocusTrackingFailed ? snapshot : null;
      const orFail = <A>(effect: Effect.Effect<A>) =>
        failed === null ? effect : Effect.andThen(effect, Effect.fail(failed));
      const read = Effect.isEffect(snapshot)
        ? snapshot
        : snapshot instanceof FocusTrackingFailed
          ? Effect.fail(snapshot)
          : Effect.succeed(snapshot);
      const tracker = FocusTracker.of({
        current: read,
        watch: changes ?? Stream.fromEffect(read),
        permission: orFail(Ref.get(current)),
        requestPermission: orFail(
          Ref.update(log, (l) => ({ permissionRequests: l.permissionRequests + 1 })).pipe(
            Effect.andThen(permission.answer ?? Effect.void),
            Effect.andThen(Ref.set(current, permission.after)),
            Effect.as(permission.after),
          ),
        ),
      });
      return Layer.mergeAll(
        Layer.succeed(FocusTracker, tracker),
        Layer.succeed(FocusTrackerLog, log),
      );
    }),
  );

/** The registered adapters: none by default, with a fallback that reports the default target. */
export const AppAdaptersTest = (all: ReadonlyArray<AppAdapter> = []) =>
  Layer.succeed(
    AppAdapters,
    AppAdapters.of({
      all,
      fallback: makeAppAdapter({ id: "test-fallback", bundleIds: [] }),
    }),
  );

interface ShownWindow {
  readonly kind: WindowKind;
  readonly bounds: Rect | undefined;
  /** Set when this entry is a `hide`. */
  readonly hidden?: true;
  /** Set when this entry is a `moveTo`: `bounds` holds the position. */
  readonly moved?: true;
}

/** What OverlayWindowsTest saw. Read it with `yield* OverlayWindowsLog` in a test. */
export class OverlayWindowsLog extends Context.Service<
  OverlayWindowsLog,
  Ref.Ref<ReadonlyArray<ShownWindow>>
>()("kladd/core/testing/OverlayWindowsLog") {}

const testSize = { width: 300, height: 400 };
const testDisplay = { x: 0, y: 0, width: 1440, height: 900 };

/**
 * Records every `show`, `hide` and `moveTo` in OverlayWindowsLog. Every window is 300x400 on a 1440x900
 * screen.
 */
export const OverlayWindowsTest = Layer.unwrap(
  Effect.gen(function* () {
    const log = yield* Ref.make<ReadonlyArray<ShownWindow>>([]);
    const windows = OverlayWindows.of({
      show: (kind, bounds) => Ref.update(log, (shown) => [...shown, { kind, bounds }]),
      hide: (kind) =>
        Ref.update(log, (shown): ReadonlyArray<ShownWindow> => [
          ...shown,
          { kind, bounds: undefined, hidden: true },
        ]),
      prepare: () => Effect.void,
      moveTo: (kind, { x, y }) =>
        Ref.update(log, (shown): ReadonlyArray<ShownWindow> => [
          ...shown,
          { kind, bounds: { x, y, ...testSize }, moved: true },
        ]),
      setClickThrough: () => Effect.void,
      fit: () => Effect.void,
      size: () => testSize,
      workArea: () => Effect.succeed(testDisplay),
      mainDisplay: Effect.succeed(testDisplay),
    });
    return Layer.mergeAll(
      Layer.succeed(OverlayWindows, windows),
      Layer.succeed(OverlayWindowsLog, log),
    );
  }),
);

/** What CodingAgentsTest saw: every prompt it was asked to run. Read it with `yield* CodingAgentsLog`. */
export class CodingAgentsLog extends Context.Service<
  CodingAgentsLog,
  Ref.Ref<ReadonlyArray<AgentPrompt>>
>()("kladd/core/testing/CodingAgentsLog") {}

/**
 * Runs no agent. Each run reports `activities`, their paths relative to its `cwd`; given a
 * CodingAgentFailed, it then fails with it.
 */
export const CodingAgentsTest = (
  failure?: CodingAgentFailed,
  activities: ReadonlyArray<AgentActivity> = [],
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const log = yield* Ref.make<ReadonlyArray<AgentPrompt>>([]);
      const agents = CodingAgents.of({
        run: (prompt) =>
          Ref.update(log, (prompts) => [...prompts, prompt]).pipe(
            Effect.andThen(
              Effect.forEach(activities, ({ kind, path }) =>
                prompt.onActivity === undefined
                  ? Effect.void
                  : prompt.onActivity({ kind, path: `${prompt.cwd}/${path}` }),
              ),
            ),
            Effect.andThen(failure === undefined ? Effect.void : Effect.fail(failure)),
          ),
      });
      return Layer.mergeAll(
        Layer.succeed(CodingAgents, agents),
        Layer.succeed(CodingAgentsLog, log),
      );
    }),
  );

/** What SummaryAgentTest saw: every folder it was asked to summarize. Read it with `yield* SummaryAgentLog`. */
export class SummaryAgentLog extends Context.Service<
  SummaryAgentLog,
  Ref.Ref<ReadonlyArray<string>>
>()("kladd/core/testing/SummaryAgentLog") {}

/**
 * Writes no file. Each summarize reports `activities`, their paths relative to its folder; given a
 * SummaryFailed, it then fails with it.
 */
export const SummaryAgentTest = (
  failure?: SummaryFailed,
  activities: ReadonlyArray<AgentActivity> = [],
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const log = yield* Ref.make<ReadonlyArray<string>>([]);
      const agent = SummaryAgent.of({
        summarize: (folder, onActivity) =>
          Ref.update(log, (folders) => [...folders, folder]).pipe(
            Effect.andThen(
              Effect.forEach(activities, ({ kind, path }) =>
                onActivity({ kind, path: `${folder}/${path}` }),
              ),
            ),
            Effect.andThen(failure === undefined ? Effect.void : Effect.fail(failure)),
          ),
      });
      return Layer.mergeAll(
        Layer.succeed(SummaryAgent, agent),
        Layer.succeed(SummaryAgentLog, log),
      );
    }),
  );

/**
 * Writes no file; every frame succeeds. A media file plays for its seconds in `durations`; any
 * other doesn't play.
 */
export const VideoFramesTest = (durations: Readonly<Record<string, number>> = {}) =>
  Layer.succeed(
    VideoFrames,
    VideoFrames.of({
      frameAt: () => Effect.void,
      duration: (media) =>
        media in durations
          ? Effect.succeed(durations[media]!)
          : Effect.fail(new VideoFrameFailed({ reason: `${media} doesn't play` })),
    }),
  );

/** What InkCanvasTest drew, every frame in order. Read it with `yield* InkCanvasLog` in a test. */
export class InkCanvasLog extends Context.Service<InkCanvasLog, Ref.Ref<ReadonlyArray<InkFrame>>>()(
  "kladd/core/testing/InkCanvasLog",
) {}

/** Draws nothing; keeps each frame in InkCanvasLog, and the last one for `frames`. */
export const InkCanvasTest = Layer.unwrap(
  Effect.gen(function* () {
    const log = yield* Ref.make<ReadonlyArray<InkFrame>>([]);
    const now = yield* SubscriptionRef.make(emptyInk);
    const canvas = InkCanvas.of({
      draw: (frame) =>
        Ref.update(log, (all) => [...all, frame]).pipe(
          Effect.andThen(SubscriptionRef.set(now, frame)),
        ),
      frames: SubscriptionRef.changes(now),
    });
    return Layer.mergeAll(Layer.succeed(InkCanvas, canvas), Layer.succeed(InkCanvasLog, log));
  }),
);
