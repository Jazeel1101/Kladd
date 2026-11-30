import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { CodingAgents } from "@kladd/core";
import { Effect, FileSystem, Layer } from "effect";
import { StorageConfig } from "../StorageConfig";
import {
  type AcpAgent,
  CodingAgentsAcp,
  acpAgents,
  allowOption,
  toolActivity,
} from "./CodingAgentsAcp";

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

describe("toolActivity", () => {
  it("names each file a read or edit tool call names, once, even before its kind is known", () => {
    const activity = toolActivity();
    assert.deepStrictEqual(
      activity({
        sessionUpdate: "tool_call",
        toolCallId: "1",
        title: "Read",
        kind: "read",
        locations: [{ path: "/s/overview.md" }],
      }),
      [{ kind: "read", path: "/s/overview.md" }],
    );
    assert.deepStrictEqual(
      activity({
        sessionUpdate: "tool_call_update",
        toolCallId: "1",
        status: "completed",
        locations: [{ path: "/s/overview.md" }],
      }),
      [],
    );
    assert.deepStrictEqual(
      activity({
        sessionUpdate: "tool_call_update",
        toolCallId: "2",
        rawInput: { file_path: "a" },
      }),
      [],
    );
    assert.deepStrictEqual(
      activity({ sessionUpdate: "tool_call_update", toolCallId: "2", kind: "edit" }),
      [{ kind: "edit", path: "a" }],
    );
    assert.deepStrictEqual(
      activity({
        sessionUpdate: "tool_call",
        toolCallId: "3",
        title: "ls",
        kind: "execute",
        rawInput: { path: "/s" },
      }),
      [],
    );
  });
});

/** Makes its `.claude/` and exits before it speaks ACP, as a broken install would. */
const exitsEarly = "mkdir -p .claude/agent; exit 1";

/** Answers the first request, `initialize`, with ACP's auth_required error, as a logged-out agent does. */
const wantsLogin = [
  "read line",
  `id=$(printf '%s' "$line" | grep -o '"id":[^,}]*' | head -1 | cut -d: -f2)`,
  `printf '{"jsonrpc":"2.0","id":%s,"error":{"code":-32000,"message":"Authentication required"}}\n' "$id"`,
  "sleep 5",
].join("; ");

/** Claude Code "installed" at `cli`, which runs `script` with `-c`. */
const claudeAt = (cli: string, script: string): AcpAgent => ({
  ...acpAgents.claude,
  locations: () => [cli],
  command: () => ({ command: cli, args: ["-c", script], env: {} }),
});

/** Runs Claude Code at `cli` in a folder, with the student's own `.claude/settings.json` or not. */
const runClaude = (cli: string, studentSettings: boolean, script = exitsEarly) =>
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
          { ...acpAgents, claude: claudeAt(cli, script) },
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
      assert.strictEqual(failure.failure, "not-installed");
    }),
  );

  it.effect("fails as not logged in when the agent answers with ACP's auth_required", () =>
    Effect.gen(function* () {
      const { failure } = yield* runClaude("/bin/sh", false, wantsLogin);
      assert.strictEqual(failure.failure, "not-logged-in");
      assert.match(failure.reason, /^Claude Code: Authentication required/);
    }),
  );

  it.effect(
    "fails, naming the agent, when it exits before it speaks ACP, and removes what it made",
    () =>
      Effect.gen(function* () {
        const { failure, agentFolder } = yield* runClaude("/bin/sh", false);
        assert.match(failure.reason, /^Claude Code: /);
        assert.strictEqual(failure.failure, "other");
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
