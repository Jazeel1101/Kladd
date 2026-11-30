import { Effect, Stream } from "effect";
import { KladdClient } from "../rpc";

/** The logging overlay: open or not, and the writing target. */
export const loggingOverlayAtom = KladdClient.runtime.atom(
  Stream.unwrap(
    KladdClient.use((client) => Effect.succeed(client("WatchLoggingOverlay", undefined))),
  ),
);

/** The ended session's summary: being written, written or failed; null without an ended session. */
export const summaryAtom = KladdClient.runtime.atom(
  Stream.unwrap(KladdClient.use((client) => Effect.succeed(client("WatchSummary", undefined)))),
);

/** Writes the failed summary again. Use with `{ payload: undefined }`. */
export const retrySummaryAtom = KladdClient.mutation("RetrySummary");
/** Puts a screenshot on the clipboard. Use with `{ payload: { session, id } }`. */
export const copyScreenshotAtom = KladdClient.mutation("CopyScreenshot");
