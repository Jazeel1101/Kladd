import { sessionState } from "@kladd/domain";
import { Effect, Option, Scope, Stream } from "effect";
import { Sessions } from "./Sessions";

/**
 * Runs `during` in a scope of its own each time a session becomes active, and closes that scope
 * when the session ends (before logging mode) or the caller's scope closes. Between sessions
 * nothing of it runs: what Kladd holds only while recording, such as its global shortcuts.
 */
export const whileSessionActive = Effect.fn("whileSessionActive")(function* <R>(
  during: Effect.Effect<void, never, R>,
): Effect.fn.Return<void, never, Sessions | Scope.Scope | Exclude<R, Scope.Scope>> {
  const sessions = yield* Sessions;
  yield* sessions.changes.pipe(
    Stream.map(Option.exists((session) => sessionState(session) === "active")),
    Stream.changes,
    Stream.switchMap((active) =>
      active ? Stream.unwrap(Effect.as(during, Stream.never)) : Stream.empty,
    ),
    Stream.runDrain,
    Effect.forkScoped,
  );
});
