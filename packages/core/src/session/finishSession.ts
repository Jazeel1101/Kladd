import { type SummaryStep, clipStepAt, nextSteps, renderOverview } from "@kladd/domain";
import { DateTime, Effect, Option, Ref } from "effect";
import { SessionStore } from "../ports/SessionStore";
import { SummaryAgent } from "../ports/SummaryAgent";
import { Clips } from "./Clips";

/**
 * Derives the files of a session folder that are made once the session has ended: each clip's
 * `transcript.jsonl` (with its language in `clip.json`) when it has sound, then `overview.md`,
 * then `summary.md` from the summary agent unless the session is already logged or has one, which
 * a failed rerun would otherwise lose. Reads only the raw files, so it can rebuild them at
 * any time. A failed transcription still writes `overview.md`; a failed summary fails it with
 * SummaryFailed, last, for Sessions to show: the student retries or writes their log without it.
 * `onSteps` is told the summary agent's steps each time they change.
 */
export const finishSession = Effect.fn("finishSession")(function* (
  folder: string,
  onSteps: (steps: ReadonlyArray<SummaryStep>) => Effect.Effect<void>,
) {
  const store = yield* SessionStore;
  yield* (yield* Clips).transcribe(folder);
  const input = yield* store.read(folder);
  yield* store.writeOverview(folder, renderOverview(input));
  if (input.session.loggedAt !== null || Option.isSome(yield* store.summary(folder))) return;
  const local = DateTime.zoneMakeLocal();
  const clips = Object.fromEntries(
    input.clips.map((clip) => [
      clip.name,
      clipStepAt(DateTime.setZone(clip.info.startedAt, local)),
    ]),
  );
  const steps = yield* Ref.make<ReadonlyArray<SummaryStep>>([]);
  yield* (yield* SummaryAgent).summarize(folder, (activity) =>
    Ref.modify(steps, (before) => {
      const after = nextSteps(before, activity, folder, clips);
      return [after === before ? Option.none() : Option.some(after), after];
    }).pipe(Effect.flatMap(Option.match({ onNone: () => Effect.void, onSome: onSteps }))),
  );
});
