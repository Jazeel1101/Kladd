import { Effect, Stream } from "effect";
import { KladdClient } from "../rpc";

/**
 * The open session (or null), updated live: it starts, ends and is logged in main, from the pill
 * and the menu, so the UI subscribes instead of refetching.
 */
export const sessionAtom = KladdClient.runtime.atom(
  Stream.unwrap(KladdClient.use((client) => Effect.succeed(client("WatchSession", undefined)))),
);

/** Every session that is not active, newest first, updated on every change. */
export const pastSessionsAtom = KladdClient.runtime.atom(
  Stream.unwrap(
    KladdClient.use((client) => Effect.succeed(client("WatchPastSessions", undefined))),
  ),
);

/** When the clip recording now started, or null, updated live: ⌥⇧C and the menu toggle it in main. */
export const clipAtom = KladdClient.runtime.atom(
  Stream.unwrap(KladdClient.use((client) => Effect.succeed(client("WatchClip", undefined)))),
);

/** Whether the pill's Annotate is on, updated live: it turns off in main when the clip stops. */
export const annotateAtom = KladdClient.runtime.atom(
  Stream.unwrap(KladdClient.use((client) => Effect.succeed(client("WatchAnnotate", undefined)))),
);
/** Use with `{ payload: { on } }`. */
export const setAnnotateAtom = KladdClient.mutation("SetAnnotate");

/** Main shows any error of these itself. Use each with `{ payload: undefined }`. */
export const finishLoggingAtom = KladdClient.mutation("FinishLogging");
export const toggleClipAtom = KladdClient.mutation("ToggleClip");
