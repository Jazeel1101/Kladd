import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { CodingAgents } from "@kladd/core";
import { Effect, FileSystem, Layer } from "effect";
import { StorageConfig } from "../StorageConfig";
import { type AcpAgent, CodingAgentsAcp, acpAgents, allowOption } from "./CodingAgentsAcp";

describe("allowOption", () => {
  it("allows once before always, and never rejects", () => {
    assert.strictEqual(
      allowOption([
        { optionId: "always", name: "Always", kind: "allow_always" },
        { optionId: "once", name: "Once", kind: "allow_once" },
        { optionId: "no", name: "No", kind: "reject_once" },
      ])?.optionId,
      "once",
    );
    assert.strictEqual(
      allowOption([{ optionId: "always", name: "Always", kind: "allow_always" }])?.optionId,
      "always",
    );
    assert.isUndefined(allowOption([{ optionId: "no", name: "No", kind: "reject_once" }]));
  });
});

/** Claude Code "installed" at `cli`, started as `cli` with no arguments, leaving `.claude/`. */
const claudeAt = (cli: string): AcpAgent => ({
  ...acpAgents.claude,
  locations: () => [cli],
  command: () => ({ command: cli, args: [], env: {} }),
});

const runClaude = (cli: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const cwd = yield* fs.makeTempDirectoryScoped();
    yield* fs.makeDirectory(`${cwd}/.claude`);
    const failure = yield* Effect.flatMap(CodingAgents, (agents) =>
      agents.run({ agent: "claude", model: "claude-sonnet-5-5", cwd, tools: [], prompt: () => "" }),
    ).pipe(
      Effect.provide(
        CodingAgentsAcp(
          { node: "/no/node", packageDir: (name) => name },
          { ...acpAgents, claude: claudeAt(cli) },
        ).pipe(
          Layer.provide(
            Layer.succeed(StorageConfig, StorageConfig.of({ dataDir: cwd, appVersion: "0" })),
          ),
        ),
      ),
      Effect.flip,
    );
    return { failure, left: yield* fs.exists(`${cwd}/.claude`) };
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

describe("CodingAgentsAcp", () => {
  it.effect("fails when the agent is not installed", () =>
    Effect.gen(function* () {
      const { failure } = yield* runClaude("/no/such/claude");
      assert.strictEqual(failure.reason, "Claude Code is not installed");
    }),
  );

  it.effect(
    "fails, naming the agent, when it exits before it speaks ACP, and cleans up after it",
    () =>
      Effect.gen(function* () {
        const { failure, left } = yield* runClaude("/usr/bin/false");
        assert.match(failure.reason, /^Claude Code: /);
        assert.isFalse(left);
      }),
  );
});
