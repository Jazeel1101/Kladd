import type { ScreenCaptureFailed, ScreenCapturePermissionDenied } from "@kladd/domain";
import {
  Context,
  DateTime,
  Deferred,
  Effect,
  Exit,
  Layer,
  Option,
  Ref,
  Scope,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect";
import { ClipCapture, type ClipCaptureHandle } from "../ports/ClipCapture";
import { SessionStore } from "../ports/SessionStore";
import { Transcriber } from "../ports/Transcriber";
import { VideoFrames } from "../ports/VideoFrames";

/** The clip being recorded. */
interface Running {
  readonly folder: string;
  readonly startedAt: DateTime.Utc;
  readonly handle: ClipCaptureHandle;
  readonly scope: Scope.Closeable;
}

/** The active work session: its folder, and done once end is called, which cancels a clip start. */
interface Session {
  readonly folder: string;
  readonly ending: Deferred.Deferred<void>;
}

/**
 * Use case: start and stop clips (GLOSSARY: "klipp") inside the active work session, each in its
 * own folder in the session folder, and transcribe them after they stop. Sessions tells it when
 * a session begins and ends; without one, toggle does nothing.
 */
export class Clips extends Context.Service<
  Clips,
  {
    /**
     * Starts a clip in the active session, or stops the one recording, then transcribes it in the
     * background. Does nothing without an active session. A clip whose capture fails to start, or
     * is cancelled by end before it records, is removed.
     */
    readonly toggle: Effect.Effect<void, ScreenCapturePermissionDenied | ScreenCaptureFailed>;
    /** When the clip recording now started (none without one), then on every start and stop. */
    readonly changes: Stream.Stream<Option.Option<DateTime.Utc>>;
    /**
     * The pill's Annotate: while on, the recording clip's pointer draws ink as if ⇧ were held.
     * Does nothing without a recording clip; turns off when the clip stops.
     */
    readonly annotate: (on: boolean) => Effect.Effect<void>;
    /** Whether Annotate is on now, then every change. */
    readonly annotating: Stream.Stream<boolean>;
    /** For Sessions: the session writing `folder` is capturing, so clips go into it. */
    readonly begin: (folder: string) => Effect.Effect<void>;
    /**
     * For Sessions, before the session capture stops: interrupts a clip still starting, stops a
     * recording one, without transcribing it (finishSession does), and takes no more clips until
     * the next begin.
     */
    readonly end: Effect.Effect<void>;
    /**
     * For Sessions at launch, before begin: gives every clip of `folder` that a crash or force
     * quit cut off a stop time, where its video ends, or its sound without one. Removes such a clip
     * if it recorded neither, and leaves one whose files don't play as it is.
     */
    readonly recover: (folder: string) => Effect.Effect<void>;
    /**
     * Transcribes every clip of a session folder that has sound and no transcript, and stores its
     * language. Skips the clip starting or recording. Waits for a transcription already running,
     * and skips a clip it finished. A failed transcription is logged, and leaves the clip
     * untranscribed.
     */
    readonly transcribe: (folder: string) => Effect.Effect<void>;
  }
>()("kladd/core/Clips") {
  static readonly layer = Layer.effect(
    Clips,
    Effect.gen(function* () {
      const capture = yield* ClipCapture;
      const store = yield* SessionStore;
      const transcriber = yield* Transcriber;
      const media = yield* VideoFrames;
      const session = yield* Ref.make(Option.none<Session>());
      const running = yield* SubscriptionRef.make(Option.none<Running>());
      const annotating = yield* SubscriptionRef.make(false);
      // The clip folder from createClip until it has stopped, which transcription leaves alone.
      const recording = yield* Ref.make(Option.none<string>());
      // Toggles, begin and end check, then change, the running clip; one at a time.
      const exclusive = Semaphore.withPermit(yield* Semaphore.make(1));
      // One Whisper run at a time, so a clip is never transcribed twice at once.
      const whisper = Semaphore.withPermit(yield* Semaphore.make(1));
      const layerScope = yield* Effect.scope;

      const transcribeIn = Effect.fn("Clips.transcribe")(function* (folder: string, only?: string) {
        for (const clip of yield* store.untranscribed(folder)) {
          if (only !== undefined && clip.folder !== only) continue;
          if (Option.contains(yield* Ref.get(recording), clip.folder)) continue;
          yield* transcriber.transcribe(clip.audio, clip.transcript).pipe(
            Effect.flatMap((language) =>
              store.updateClip(clip.folder, (info) => ({ ...info, language })),
            ),
            Effect.catchTag("TranscriptionFailed", (error) =>
              Effect.logWarning("Could not transcribe the clip", error.reason),
            ),
          );
        }
      }, whisper);

      const markStopped = Effect.fn("Clips.markStopped")(function* (
        folder: string,
        stoppedAt: DateTime.Utc,
      ) {
        yield* store.updateClip(folder, (info) => ({ ...info, stoppedAt }));
        yield* Ref.set(recording, Option.none());
      });

      // Always stops: a capture that fails to finish is logged, and the clip kept as it is.
      const stopRunning = Effect.gen(function* () {
        const clip = yield* SubscriptionRef.getAndSet(running, Option.none());
        if (Option.isNone(clip)) return Option.none<string>();
        yield* SubscriptionRef.set(annotating, false);
        const { folder, handle, scope } = clip.value;
        // The clip's files end at the stop request; the helper takes a moment to finish them.
        const stoppedAt = yield* DateTime.now;
        yield* handle.stop.pipe(
          Effect.catchTag("ScreenCaptureFailed", (error) =>
            Effect.logWarning("The clip capture did not stop cleanly", error.reason),
          ),
        );
        yield* Scope.close(scope, Exit.void);
        yield* markStopped(folder, stoppedAt);
        return Option.some(folder);
      });

      const toggle = Effect.gen(function* () {
        const active = yield* Ref.get(session);
        if (Option.isNone(active)) return;
        const { folder, ending } = active.value;
        const stopped = yield* stopRunning;
        if (Option.isSome(stopped)) {
          yield* transcribeIn(folder, stopped.value).pipe(
            Effect.ignoreCause({ log: "Warn", message: "Could not transcribe the clip" }),
            Effect.forkIn(layerScope),
          );
          return;
        }
        const clip = yield* store.createClip(folder, {
          startedAt: yield* DateTime.now,
          stoppedAt: null,
          language: null,
        });
        yield* Ref.set(recording, Option.some(clip));
        const scope = yield* Scope.make();
        // A clip that never recorded is no clip: its folder goes, and the next one takes its name.
        const discard = (exit: Exit.Exit<unknown, unknown>) =>
          Scope.close(scope, exit).pipe(
            Effect.andThen(store.removeClip(clip)),
            Effect.andThen(Ref.set(recording, Option.none())),
          );
        // A start that never reports ready must not keep end, so the session's stop, waiting.
        const handle = yield* capture.start(clip).pipe(
          Scope.provide(scope),
          Effect.asSome,
          Effect.raceFirst(Effect.as(Deferred.await(ending), Option.none<ClipCaptureHandle>())),
          Effect.onError((cause) => discard(Exit.failCause(cause))),
        );
        if (Option.isNone(handle)) return yield* discard(Exit.void);
        // Times in the clip's files count from its first frame, which is about when start succeeds.
        const startedAt = yield* DateTime.now;
        yield* store.updateClip(clip, (info) => ({ ...info, startedAt }));
        yield* SubscriptionRef.set(
          running,
          Option.some({ folder: clip, startedAt, handle: handle.value, scope }),
        );
      }).pipe(exclusive, Effect.withSpan("Clips.toggle"));

      const recover = Effect.fn("Clips.recover")(function* (folder: string) {
        for (const clip of yield* store.unstopped(folder)) {
          // Only the last clip can have recorded nothing: one at a time, and this runs before begin.
          if (clip.media.length === 0) {
            yield* Effect.logWarning(
              "Removed a clip a crash cut off before it recorded",
              clip.folder,
            );
            yield* store.removeClip(clip.folder);
            continue;
          }
          const seconds = yield* Effect.firstSuccessOf(clip.media.map(media.duration)).pipe(
            Effect.tapError((error) =>
              Effect.logWarning(
                "Could not tell where a clip cut off by a crash ends",
                error.reason,
              ),
            ),
            Effect.option,
          );
          if (Option.isNone(seconds)) continue;
          const stoppedAt = DateTime.add(clip.startedAt, {
            milliseconds: Math.round(seconds.value * 1000),
          });
          yield* store.updateClip(clip.folder, (info) => ({ ...info, stoppedAt }));
          yield* Effect.logInfo(
            `Recovered a clip cut off by a crash, ${seconds.value} s long`,
            clip.folder,
          );
        }
      });

      const annotate = Effect.fn("Clips.annotate")(function* (on: boolean) {
        const clip = yield* SubscriptionRef.get(running);
        if (Option.isNone(clip)) return;
        yield* clip.value.handle.annotate(on);
        yield* SubscriptionRef.set(annotating, on);
      }, exclusive);

      return Clips.of({
        toggle,
        recover,
        changes: SubscriptionRef.changes(running).pipe(
          Stream.map(Option.map((clip) => clip.startedAt)),
        ),
        annotate,
        annotating: SubscriptionRef.changes(annotating),
        begin: (folder) =>
          Deferred.make<void>().pipe(
            Effect.flatMap((ending) => Ref.set(session, Option.some({ folder, ending }))),
            exclusive,
          ),
        // Outside the permit: a clip start holds it until it is ready or cancelled.
        end: Ref.get(session).pipe(
          Effect.flatMap(
            Option.match({
              onNone: () => Effect.void,
              onSome: ({ ending }) => Deferred.succeed(ending, undefined),
            }),
          ),
          Effect.andThen(
            stopRunning.pipe(Effect.andThen(Ref.set(session, Option.none())), exclusive),
          ),
        ),
        transcribe: (folder) => transcribeIn(folder),
      });
    }),
  );
}
