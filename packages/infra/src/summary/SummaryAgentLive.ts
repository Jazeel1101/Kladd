import { CodingAgents, SummaryAgent, VideoFrames, agentTool } from "@kladd/core";
import {
  type AgentActivity,
  SummaryFailed,
  clipFiles,
  clipFrameName,
  clipsFolder,
  sessionFiles,
  summaryAgent,
  summaryInstructions,
} from "@kladd/domain";
import { Effect, FileSystem, Layer, Path, Schema } from "effect";

/** How long a summary may take before Kladd gives up on it. */
const summaryTimeout = "15 minutes";

const FrameAt = Schema.Struct({
  clip: Schema.String.check(Schema.isPattern(/^\d{3}$/)),
  t: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
});

/**
 * SummaryAgent that asks the student's coding agent (`summaryAgent`, through CodingAgents) to
 * write `summary.md` in the session folder, with `frame_at` to see a clip's video. Fails, for
 * Sessions to log, when the agent fails or writes no `summary.md`; a partial one is removed, so
 * the folder stays unfinished and is tried again.
 */
export const SummaryAgentLive = Layer.effect(
  SummaryAgent,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const agents = yield* CodingAgents;
    const frames = yield* VideoFrames;

    const frameAt = (folder: string) =>
      agentTool({
        name: "frame_at",
        description:
          "Saves the frame of a clip's screen.mp4 at time t (seconds since that clip started) as a JPEG, and returns its path to read.",
        input: FrameAt,
        run: ({ clip, t }) => {
          const file = path.join(clipsFolder, clip, clipFiles.frames, clipFrameName(t));
          return frames
            .frameAt(
              path.join(folder, clipsFolder, clip, clipFiles.video),
              t,
              path.join(folder, file),
            )
            .pipe(
              Effect.as({ text: file, isError: false }),
              Effect.catchTag("VideoFrameFailed", (error) =>
                Effect.succeed({ text: error.reason, isError: true }),
              ),
            );
        },
      });

    const summarize = Effect.fn("SummaryAgent.summarize")(function* (
      folder: string,
      onActivity: (activity: AgentActivity) => Effect.Effect<void>,
    ) {
      const summary = path.join(folder, sessionFiles.summary);
      yield* agents
        .run({
          ...summaryAgent,
          cwd: folder,
          tools: [frameAt(folder)],
          onActivity,
          prompt: (tools) =>
            `${summaryInstructions(tools.includes("frame_at"))}\n\nSummarize this session.`,
        })
        .pipe(
          Effect.mapError(({ failure, reason }) => new SummaryFailed({ failure, reason })),
          Effect.timeoutOrElse({
            duration: summaryTimeout,
            orElse: () =>
              Effect.fail(
                new SummaryFailed({
                  failure: "other",
                  reason: `no summary after ${summaryTimeout}`,
                }),
              ),
          }),
        );
      if (!(yield* fs.exists(summary).pipe(Effect.orElseSucceed(() => false)))) {
        return yield* new SummaryFailed({
          failure: "other",
          reason: `no ${sessionFiles.summary} was written`,
        });
      }
    });

    return SummaryAgent.of({
      summarize: (folder, onActivity) =>
        summarize(folder, onActivity).pipe(
          // On interruption too, such as Kladd quitting: a partial file would mark the folder finished.
          Effect.onError(() =>
            fs.remove(path.join(folder, sessionFiles.summary), { force: true }).pipe(Effect.ignore),
          ),
        ),
    });
  }),
);
