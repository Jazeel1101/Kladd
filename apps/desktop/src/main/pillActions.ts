import { Clips, Screenshots, SessionStore, Sessions } from "@kladd/core";
import {
  type ScreenshotId,
  type SessionId,
  captureErrorMessage,
  sessionAlreadyOpenMessage,
  appName,
} from "@kladd/domain";
import { ClipboardItem, clipboard, dialog } from "electron";
import { Context, Effect, Layer, Option } from "effect";
import { readFile } from "node:fs/promises";

/**
 * What the pill's buttons and menu do. Each shows its failure in a dialog, so none fails; one the
 * pill only offers in another state (ending a session that already ended) is a race, and ignored.
 */
export class PillActions extends Context.Service<
  PillActions,
  {
    readonly start: Effect.Effect<void>;
    readonly end: Effect.Effect<void>;
    readonly pause: Effect.Effect<void>;
    readonly resume: Effect.Effect<void>;
    readonly finishLogging: Effect.Effect<void>;
    readonly screenshot: Effect.Effect<void>;
    readonly clip: Effect.Effect<void>;
    /** Puts a session's screenshot on the clipboard, for the student's log; main, as the overlay has no focus. */
    readonly copyScreenshot: (session: SessionId, id: ScreenshotId) => Effect.Effect<void>;
  }
>()("kladd/desktop/PillActions") {}

const showError = (message: string) => Effect.sync(() => dialog.showErrorBox(appName, message));

export const PillActionsLive = Layer.effect(
  PillActions,
  Effect.gen(function* () {
    const sessions = yield* Sessions;
    const screenshots = yield* Screenshots;
    const clips = yield* Clips;
    const store = yield* SessionStore;
    return PillActions.of({
      // Auto mode is not offered yet.
      start: sessions.start("manual").pipe(
        Effect.asVoid,
        Effect.catchTag("SessionAlreadyOpen", () => showError(sessionAlreadyOpenMessage)),
        Effect.catchTags({
          ScreenCapturePermissionDenied: (error) =>
            showError(captureErrorMessage(error._tag, "start the session")),
          ScreenCaptureFailed: (error) =>
            showError(captureErrorMessage(error._tag, "start the session")),
        }),
      ),
      end: sessions.end.pipe(
        Effect.asVoid,
        Effect.catchTag("NoActiveSession", () => Effect.void),
      ),
      pause: sessions.pause.pipe(
        Effect.asVoid,
        Effect.catchTag("NoActiveSession", () => Effect.void),
      ),
      resume: sessions.resume.pipe(
        Effect.asVoid,
        Effect.catchTag("NoActiveSession", () => Effect.void),
      ),
      finishLogging: sessions.finishLogging.pipe(
        Effect.asVoid,
        Effect.catchTag("NoEndedSession", () => Effect.void),
      ),
      screenshot: screenshots.take.pipe(
        Effect.catch((error) => showError(captureErrorMessage(error._tag, "take the screenshot"))),
      ),
      clip: clips.toggle.pipe(
        Effect.catch((error) => showError(captureErrorMessage(error._tag, "record the clip"))),
      ),
      copyScreenshot: Effect.fn("PillActions.copyScreenshot")(
        function* (session, id) {
          const folder = yield* store.folder(session);
          if (Option.isNone(folder)) return;
          const file = yield* store.screenshotFile(folder.value, id);
          const bytes = yield* Effect.tryPromise(() => readFile(file));
          const png = new Blob([bytes], { type: "image/png" });
          yield* Effect.tryPromise(() =>
            clipboard.write([new ClipboardItem({ "image/png": png })]),
          );
        },
        Effect.catch((error) => Effect.logWarning("Could not copy the screenshot", error)),
      ),
    });
  }),
);
