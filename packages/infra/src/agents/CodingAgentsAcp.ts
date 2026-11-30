import { fromMcpServer } from "@agentclientprotocol/sdk/experimental/mcp-server";
import * as acp from "@agentclientprotocol/sdk/unstable";
import { type AgentPrompt, type AgentTool, CodingAgents } from "@kladd/core";
import {
  type AgentActivity,
  type AgentFailure,
  CodingAgentFailed,
  type CodingAgentId,
} from "@kladd/domain";
import { McpServer } from "@modelcontextprotocol/server";
import {
  type Cause,
  Config,
  Effect,
  Fiber,
  FiberSet,
  FileSystem,
  Layer,
  Option,
  Path,
  Queue,
  Schema,
  Stream,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { StorageConfig } from "../StorageConfig";

/** How Kladd starts an ACP agent: a command, its arguments and what it adds to the environment. */
export interface AgentCommand {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly env: Readonly<Record<string, string>>;
}

/** What starts an ACP adapter that ships with Kladd: Kladd's own Node (Electron's, as Node). */
export interface AcpRuntime {
  readonly node: string;
  /** The folder of an npm package, from where Kladd is installed. */
  readonly packageDir: (name: string) => string;
}

/**
 * How Kladd reaches one coding agent (GLOSSARY: "kodeagent") over ACP: where its CLI may be, how to
 * start it, and what it leaves in its working folder. Claude Code and Codex speak ACP through an
 * adapter that ships with Kladd and runs the student's own CLI; OpenCode speaks it itself.
 */
export interface AcpAgent {
  readonly name: string;
  readonly locations: (home: string) => ReadonlyArray<string>;
  readonly command: (cli: string, runtime: AcpRuntime) => AgentCommand;
  /** Folders it leaves in its working folder, which Kladd removes after the run if it made them. */
  readonly leaves: ReadonlyArray<string>;
}

/** An adapter that ships with Kladd: its package's `dist/index.js`, its bin. */
const shipped = (runtime: AcpRuntime, name: string, env: Record<string, string>) => ({
  command: runtime.node,
  args: [`${runtime.packageDir(name)}/dist/index.js`],
  env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
});

/** Every agent Kladd can run. Adding one is an entry here and a CodingAgentId. */
export const acpAgents: Readonly<Record<CodingAgentId, AcpAgent>> = {
  claude: {
    name: "Claude Code",
    locations: (home) => [
      `${home}/.local/bin/claude`,
      `${home}/.claude/local/claude`,
      "/opt/homebrew/bin/claude",
      "/usr/local/bin/claude",
    ],
    command: (cli, runtime) =>
      shipped(runtime, "@agentclientprotocol/claude-agent-acp", {
        CLAUDE_CODE_EXECUTABLE: cli,
        // Nothing of Kladd's use goes to Anthropic but the model's traffic.
        DISABLE_TELEMETRY: "1",
        DISABLE_ERROR_REPORTING: "1",
        DISABLE_AUTOUPDATER: "1",
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
      }),
    leaves: [".claude"],
  },
  codex: {
    name: "Codex",
    locations: (home) => [
      "/opt/homebrew/bin/codex",
      "/usr/local/bin/codex",
      `${home}/.local/bin/codex`,
    ],
    command: (cli, runtime) =>
      shipped(runtime, "@agentclientprotocol/codex-acp", { CODEX_PATH: cli }),
    leaves: [],
  },
  opencode: {
    name: "OpenCode",
    locations: (home) => [
      `${home}/.opencode/bin/opencode`,
      "/opt/homebrew/bin/opencode",
      "/usr/local/bin/opencode",
    ],
    command: (cli) => ({ command: cli, args: ["acp"], env: {} }),
    leaves: [],
  },
};

/** How much of an agent's stderr a failure keeps. */
const stderrTail = 2000;

/** The option of a permission request that allows it, once or always; none when it has none. */
export const allowOption = (options: ReadonlyArray<acp.PermissionOption>) =>
  options.find((option) => option.kind === "allow_once") ??
  options.find((option) => option.kind === "allow_always");

/** A file tool's raw input, as Claude Code (`file_path`) and others (`path`) send it. */
const decodeFileInput = Schema.decodeUnknownOption(
  Schema.Struct({
    file_path: Schema.optional(Schema.String),
    path: Schema.optional(Schema.String),
  }),
);

/**
 * Follows one ACP session's tool calls, and returns the files of each `session/update` that it
 * hasn't yet: what a read or edit tool call names, in its `locations` or else its `rawInput`'s
 * `file_path` or `path`, once per tool call. An update can come before its kind; its files then
 * wait for it. Paths are as the agent sent them.
 */
export const toolActivity = () => {
  const calls = new Map<string, { kind?: acp.ToolKind; paths: ReadonlyArray<string> }>();
  const told = new Set<string>();
  return (update: acp.SessionUpdate): ReadonlyArray<AgentActivity> => {
    if (update.sessionUpdate !== "tool_call" && update.sessionUpdate !== "tool_call_update") {
      return [];
    }
    const id = update.toolCallId;
    const call = calls.get(id) ?? { paths: [] };
    const input = Option.getOrUndefined(decodeFileInput(update.rawInput));
    const fromInput = input?.file_path ?? input?.path;
    const kind = update.kind ?? call.kind;
    const paths =
      update.locations !== undefined && update.locations !== null && update.locations.length > 0
        ? update.locations.map((location) => location.path)
        : typeof fromInput === "string"
          ? [fromInput]
          : call.paths;
    calls.set(id, { ...(kind === undefined ? {} : { kind }), paths });
    if (kind !== "read" && kind !== "edit") return [];
    return paths.flatMap((path) => {
      const key = `${id}\0${path}`;
      if (told.has(key)) return [];
      told.add(key);
      return [{ kind, path }];
    });
  };
};

const failed = (reason: string, failure: AgentFailure = "other") =>
  new CodingAgentFailed({ failure, reason });
const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** ACP's `auth_required` error code: the agent wants the student to log in first. */
const authRequired = -32000;

/** Why an ACP request failed: a login the agent asked for, or anything else. */
const acpFailure = (cause: unknown): AgentFailure =>
  cause instanceof acp.RequestError && cause.code === authRequired ? "not-logged-in" : "other";

/**
 * CodingAgents over ACP (`@agentclientprotocol/sdk`). The model is set with the agent's ACP
 * `model` config option; tools are one MCP server served over the ACP connection itself
 * (MCP-over-ACP), so an agent without it gets none. `agents` is the table it runs from.
 */
export const CodingAgentsAcp = (
  runtime: AcpRuntime,
  agents: Readonly<Record<CodingAgentId, AcpAgent>> = acpAgents,
) =>
  Layer.effect(
    CodingAgents,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const { appVersion } = yield* StorageConfig;
      // Read per run, so a missing one fails the run rather than Kladd's start.
      const home = Config.NonEmptyString("HOME").pipe(
        Effect.mapError(() => failed("HOME is not set")),
      );
      // Runs the tools and the agent's I/O, which the SDK calls as Promises, in this layer.
      const run = yield* FiberSet.makeRuntimePromise();

      const find = Effect.fn("CodingAgentsAcp.find")(function* (agent: AcpAgent, home: string) {
        for (const cli of agent.locations(home)) {
          if (yield* fs.exists(cli).pipe(Effect.orElseSucceed(() => false))) return cli;
        }
        return yield* failed(`${agent.name} is not installed`, "not-installed");
      });

      const mcpServer = (tools: ReadonlyArray<AgentTool>) =>
        fromMcpServer(() => {
          const server = new McpServer({ name: "kladd", version: appVersion });
          for (const tool of tools) {
            server.registerTool(
              tool.name,
              {
                description: tool.description,
                inputSchema: tool.input,
              },
              (input: unknown) =>
                run(
                  Effect.map(tool.run(input), ({ text, isError }) => ({
                    isError,
                    content: [{ type: "text" as const, text }],
                  })),
                ),
            );
          }
          return server;
        });

      /** One run, in its own scope: the agent has stopped once it closes. */
      const runAgent = Effect.fn("CodingAgentsAcp.runAgent")(function* (
        prompt: AgentPrompt,
        agent: AcpAgent,
      ) {
        const homeDir = yield* home;
        const cli = yield* find(agent, homeDir);
        const { command, args, env } = agent.command(cli, runtime);
        const input = yield* Queue.unbounded<Uint8Array, Cause.Done>();
        const handle = yield* spawner
          .spawn(
            ChildProcess.make(command, args, {
              cwd: prompt.cwd,
              extendEnv: true,
              // Kladd started from the Dock has only the system PATH; agents look for tools on it.
              env: {
                ...env,
                PATH: [
                  path.dirname(cli),
                  `${homeDir}/.local/bin`,
                  "/opt/homebrew/bin",
                  "/usr/local/bin",
                  "/usr/bin:/bin:/usr/sbin:/sbin",
                ].join(":"),
              },
              stdin: Stream.fromQueue(input),
              killSignal: "SIGTERM",
              forceKillAfter: "5 seconds",
            }),
          )
          .pipe(
            Effect.mapError((error) =>
              failed(
                `${agent.name} did not start: ${error.message}`,
                // The CLI went between find and spawn, or OpenCode's is a broken link.
                error.reason._tag === "NotFound" ? "not-installed" : "other",
              ),
            ),
          );
        const stderr = yield* handle.stderr.pipe(
          Stream.decodeText(),
          Stream.runFold(
            () => "",
            (tail, text) => (tail + text).slice(-stderrTail),
          ),
          Effect.orElseSucceed(() => ""),
          Effect.forkScoped,
        );

        const stream = acp.ndJsonStream(
          new WritableStream<Uint8Array>({
            write: (chunk) => void Queue.offerUnsafe(input, chunk),
            close: () => run(Queue.end(input)).then(() => undefined),
          }),
          Stream.toReadableStream(handle.stdout.pipe(Stream.orDie)),
        );
        const provider = new acp.McpOverAcpProvider();
        const activity = toolActivity();
        const onActivity = prompt.onActivity;
        const server = mcpServer(prompt.tools);
        const client = acp
          .client({ name: "Kladd" })
          // Kladd has no one to ask: the agent may do what it asks to.
          .onRequest(acp.methods.client.session.requestPermission, ({ params }) => {
            const allow = allowOption(params.options);
            return {
              outcome:
                allow === undefined
                  ? { outcome: "cancelled" }
                  : { outcome: "selected", optionId: allow.optionId },
            };
          })
          .onRequest(acp.methods.client.mcp.message, provider.handleRequest)
          .onNotification(acp.methods.client.session.update, ({ params }) =>
            onActivity === undefined
              ? undefined
              : run(
                  Effect.forEach(activity(params.update), ({ kind, path: file }) =>
                    onActivity({ kind, path: path.resolve(prompt.cwd, file) }),
                  ),
                ).then(() => undefined),
          );

        const end = yield* Effect.tryPromise({
          try: () =>
            client.connectWith(stream, (context) =>
              context
                .request(acp.methods.agent.initialize, {
                  protocolVersion: acp.PROTOCOL_VERSION,
                  clientInfo: { name: "Kladd", version: appVersion },
                  clientCapabilities: {},
                })
                .then(({ agentCapabilities }) => {
                  const served =
                    agentCapabilities?.mcpCapabilities?.acp === true && prompt.tools.length > 0;
                  const mcpServers = served
                    ? [
                        provider.registerServer(context, { name: "kladd", handler: server.handler })
                          .declaration,
                      ]
                    : [];
                  return context
                    .buildSession({ cwd: prompt.cwd, mcpServers })
                    .withSession((session) =>
                      context
                        .request(acp.methods.agent.session.setConfigOption, {
                          sessionId: session.sessionId,
                          configId: "model",
                          value: prompt.model,
                        })
                        .then(() =>
                          session.prompt(
                            prompt.prompt(served ? prompt.tools.map((tool) => tool.name) : []),
                          ),
                        ),
                    );
                }),
            ),
          catch: (cause) => failed(message(cause), acpFailure(cause)),
        }).pipe(
          Effect.ensuring(Effect.promise(() => server.close())),
          // What the agent printed says why it failed, such as a missing login.
          Effect.catch(({ failure, reason }) =>
            Effect.gen(function* () {
              yield* handle.kill().pipe(Effect.ignore);
              const tail = (yield* Fiber.join(stderr)).trim();
              return yield* failed(
                `${agent.name}: ${reason}${tail === "" ? "" : `\n${tail}`}`,
                failure,
              );
            }),
          ),
        );
        if (end.stopReason !== "end_turn") {
          return yield* failed(`${agent.name} stopped: ${end.stopReason}`);
        }
      }, Effect.scoped);

      const runPrompt = Effect.fn("CodingAgentsAcp.run")(function* (prompt: AgentPrompt) {
        const agent = agents[prompt.agent];
        // A folder that was there before the run is the student's, not the agent's.
        const made: Array<string> = [];
        for (const folder of agent.leaves) {
          const there = yield* fs
            .exists(path.join(prompt.cwd, folder))
            .pipe(Effect.orElseSucceed(() => true));
          if (!there) made.push(folder);
        }
        // After the agent has stopped, so it can't make them again on its way out.
        yield* runAgent(prompt, agent).pipe(
          Effect.ensuring(
            Effect.forEach(made, (folder) =>
              fs.remove(path.join(prompt.cwd, folder), { recursive: true, force: true }),
            ).pipe(Effect.ignore),
          ),
        );
      });

      return CodingAgents.of({ run: runPrompt });
    }),
  );
