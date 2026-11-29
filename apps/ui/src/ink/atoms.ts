import { Effect, Stream } from "effect";
import { KladdClient } from "../rpc";

/** The strokes to draw, updated live: main reads ⇧ and the pointer during a clip (Linux). */
export const inkAtom = KladdClient.runtime.atom(
  Stream.unwrap(KladdClient.use((client) => Effect.succeed(client("WatchInk", undefined)))),
);
