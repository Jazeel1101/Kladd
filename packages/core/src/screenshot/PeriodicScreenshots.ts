import { isPaused, periodicFocus, periodicInterval, sessionState } from "@kladd/domain";
import { Cause, Context, DateTime, Effect, Exit, Layer, Option } from "effect";
import { FocusTracker } from "../ports/FocusTracker";
import { Redactor } from "../ports/Redactor";
import { ScreenCapture } from "../ports/ScreenCapture";
import { SessionStore } from "../ports/SessionStore";
import { TextRecognizer } from "../ports/TextRecognizer";
import { Sessions } from "../session/Sessions";
import { whileSessionActive } from "../session/whileSessionActive";

/**
 * Use case: every periodicInterval of an active session, saves a periodic screenshot
 * (GLOSSARY: "periodisk skjermbilde") in its folder: captured outside the folder, read by OCR,
 * redacted by Presidio, and only then saved. Nothing the student sees changes: no flight, no tray,
 * and a failure is logged and the screenshot dropped. A paused session takes none, and none is
 * taken while the screen is private (ScreenPrivate).
 */
export class PeriodicScreenshots extends Context.Service<
  PeriodicScreenshots,
  {
    /** Takes one now, if a session is active and not paused. Never fails. */
    readonly take: Effect.Effect<void>;
  }
>()("kladd/core/PeriodicScreenshots") {
  static readonly layer = Layer.effect(
    PeriodicScreenshots,
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      const capture = yield* ScreenCapture;
      const recognizer = yield* TextRecognizer;
      const redactor = yield* Redactor;
      const focus = yield* FocusTracker;
      const store = yield* SessionStore;

      const save = Effect.fn("PeriodicScreenshots.save")(function* (folder: string) {
        const draft = yield* store.createPeriodic(folder);
        yield* Effect.gen(function* () {
          const takenAt = yield* DateTime.now;
          const [, at] = yield* Effect.all(
            [
              capture.unattendedScreenshot(draft.raw),
              focus.current.pipe(
                Effect.map(periodicFocus),
                Effect.orElseSucceed(() => null),
              ),
            ],
            { concurrency: "unbounded" },
          );
          const words = yield* recognizer.recognize(draft.raw);
          const { text, entities } = yield* redactor.redact(draft.raw, words, draft.image);
          yield* store.savePeriodic(draft, { takenAt, focus: at, entities }, text);
        }).pipe(
          // Also when the session ends mid-way: no unredacted capture outlives it.
          Effect.onExit((exit) => (Exit.isSuccess(exit) ? Effect.void : store.dropPeriodic(draft))),
        );
      });

      const take = Effect.gen(function* () {
        const current = yield* sessions.current;
        if (Option.isNone(current)) return;
        const session = current.value;
        if (sessionState(session) !== "active" || isPaused(session)) return;
        const folder = yield* store.folder(session.id);
        if (Option.isNone(folder)) return;
        yield* save(folder.value);
      }).pipe(
        // A locked Mac or a password field in front: this one is skipped, and nothing is wrong.
        Effect.catchTag("ScreenPrivate", () => Effect.void),
        // Storage failures are defects; one, such as a full disk, must not stop the next tick.
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.interrupt
            : Effect.logWarning("No periodic screenshot", cause),
        ),
        Effect.withSpan("PeriodicScreenshots.take"),
      );

      yield* whileSessionActive(
        Effect.forever(Effect.andThen(Effect.sleep(periodicInterval), take)),
      ).pipe(Effect.provideService(Sessions, sessions));

      return PeriodicScreenshots.of({ take });
    }),
  );
}
