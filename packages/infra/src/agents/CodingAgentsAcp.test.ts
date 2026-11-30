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

/**
 * Claude Code "installed" at `cli`, which makes its `.claude/` and exits before it speaks ACP, as
 * a broken install or a missing login would.
 */
const claudeAt = (cli: string): AcpAgent => ({
  ...acpAgents.claude,
  locations: () => [cli],
  command: () => ({ command: cli, args: ["-c", "mkdir -p .claude/agent; exit 1"], env: {} }),
});

/** Runs Claude Code at `cli` in a folder, with the student's own `.claude/settings.json` or not. */
const runClaude = (cli: string, studentSettings: boolean) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const cwd = yield* fs.makeTempDirectoryScoped();
    if (studentSettings) {
      yield* fs.makeDirectory(`${cwd}/.claude`);
      yield* fs.writeFileString(`${cwd}/.claude/settings.json`, "{}");
    }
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
    return {
      failure,
      agentFolder: yield* fs.exists(`${cwd}/.claude`),
      settings: yield* fs.exists(`${cwd}/.claude/settings.json`),
    };
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

describe("CodingAgentsAcp", () => {
  it.effect("fails when the agent is not installed", () =>
    Effect.gen(function* () {
      const { failure } = yield* runClaude("/no/such/claude", false);
      assert.strictEqual(failure.reason, "Claude Code is not installed");
    }),
  );

  it.effect(
    "fails, naming the agent, when it exits before it speaks ACP, and removes what it made",
    () =>
      Effect.gen(function* () {
        const { failure, agentFolder } = yield* runClaude("/bin/sh", false);
        assert.match(failure.reason, /^Claude Code: /);
        assert.isFalse(agentFolder);
      }),
  );

  it.effect("keeps a .claude/ that was there before the run", () =>
    Effect.gen(function* () {
      const { settings } = yield* runClaude("/bin/sh", true);
      assert.isTrue(settings);
    }),
  );
});
