import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { CodingAgents, SummaryAgent } from "@kladd/core";
import { CodingAgentsLog, CodingAgentsTest, VideoFramesTest } from "@kladd/core/testing";
import { type AgentActivity, CodingAgentFailed, summaryAgent } from "@kladd/domain";
import { Deferred, Effect, Fiber, FileSystem, Layer, Ref } from "effect";
import { SummaryAgentLive } from "./SummaryAgentLive";

const summarize = (agents: ReturnType<typeof CodingAgentsTest>, before?: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const folder = yield* fs.makeTempDirectoryScoped();
    if (before !== undefined) yield* fs.writeFileString(`${folder}/summary.md`, before);
    const told = yield* Ref.make<ReadonlyArray<AgentActivity>>([]);
    const result = yield* Effect.flatMap(SummaryAgent, (agent) =>
      agent.summarize(folder, (activity) => Ref.update(told, (all) => [...all, activity])),
    ).pipe(Effect.result);
    const prompts = yield* Ref.get(yield* CodingAgentsLog);
    const activities = yield* Ref.get(told);
    return { folder, result, prompts, activities, kept: yield* fs.exists(`${folder}/summary.md`) };
  }).pipe(
    Effect.scoped,
    Effect.provide(
      SummaryAgentLive.pipe(
        Layer.provideMerge(Layer.mergeAll(agents, VideoFramesTest())),
        Layer.provideMerge(NodeServices.layer),
      ),
    ),
  );

describe("SummaryAgentLive", () => {
  it.effect("asks the summary's agent and model once, in the session folder, with frame_at", () =>
    Effect.gen(function* () {
      const { folder, prompts } = yield* summarize(CodingAgentsTest());
      assert.strictEqual(prompts.length, 1);
      const [prompt] = prompts;
      assert.strictEqual(prompt?.agent, summaryAgent.agent);
      assert.strictEqual(prompt?.model, "claude-sonnet-5-5");
      assert.strictEqual(prompt?.cwd, folder);
      assert.deepStrictEqual(
        prompt?.tools.map((tool) => tool.name),
        ["frame_at"],
      );
      assert.include(prompt?.prompt(["frame_at"]), "frame_at");
      assert.notInclude(prompt?.prompt([]), "frame_at");
    }),
  );

  it.effect("tells of each file the agent reads or edits", () =>
    Effect.gen(function* () {
      const { folder, activities } = yield* summarize(
        CodingAgentsTest(undefined, [{ kind: "read", path: "overview.md" }]),
      );
      assert.deepStrictEqual(activities, [{ kind: "read", path: `${folder}/overview.md` }]);
    }),
  );

  it.effect("fails when the agent writes no summary.md", () =>
    Effect.gen(function* () {
      const { result } = yield* summarize(CodingAgentsTest());
      assert.strictEqual(result._tag, "Failure");
    }),
  );

  it.effect("succeeds when summary.md is there after the run", () =>
    Effect.gen(function* () {
      const { result, kept } = yield* summarize(CodingAgentsTest(), "# Summary");
      assert.strictEqual(result._tag, "Success");
      assert.isTrue(kept);
    }),
  );

  it.effect("removes a partial summary.md when the agent fails, and says why", () =>
    Effect.gen(function* () {
      const { result, kept } = yield* summarize(
        CodingAgentsTest(
          new CodingAgentFailed({
            failure: "not-installed",
            reason: "Claude Code is not installed",
          }),
        ),
        "# Half",
      );
      assert.strictEqual(
        result._tag === "Failure" ? result.failure.reason : "",
        "Claude Code is not installed",
      );
      assert.isFalse(kept);
    }),
  );

  it.effect(
    "removes a partial summary.md when the summary is interrupted, as when Kladd quits",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const folder = yield* fs.makeTempDirectoryScoped();
        const writing = yield* Deferred.make<void>();
        // An agent that writes half a summary, then never ends its turn.
        const stuck = Layer.succeed(
          CodingAgents,
          CodingAgents.of({
            run: () =>
              fs
                .writeFileString(`${folder}/summary.md`, "# Half")
                .pipe(
                  Effect.orDie,
                  Effect.andThen(Deferred.succeed(writing, undefined)),
                  Effect.andThen(Effect.never),
                ),
          }),
        );
        const summarizing = yield* Effect.flatMap(SummaryAgent, (agent) =>
          agent.summarize(folder, () => Effect.void),
        ).pipe(
          Effect.provide(SummaryAgentLive.pipe(Layer.provide([stuck, VideoFramesTest()]))),
          Effect.forkChild,
        );
        yield* Deferred.await(writing);
        yield* Fiber.interrupt(summarizing);
        assert.isFalse(yield* fs.exists(`${folder}/summary.md`));
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
