import type { AgentActivity, CodingAgentFailed, CodingAgentId } from "@kladd/domain";
import { Context, Effect, Schema } from "effect";
import type { StandardJSONSchemaV1, StandardSchemaV1 } from "effect/StandardSchema";

/** What a tool call answers the agent: text, and whether it is an error. */
export interface AgentToolResult {
  readonly text: string;
  readonly isError: boolean;
}

/** A tool Kladd serves the agent for one run. Make one with `agentTool`. */
export interface AgentTool {
  readonly name: string;
  readonly description: string;
  /** Checks the agent's input as sent, and describes it to the agent as JSON Schema; `run` decodes it. */
  readonly input: StandardSchemaV1<unknown, unknown> & StandardJSONSchemaV1<unknown, unknown>;
  readonly run: (input: unknown) => Effect.Effect<AgentToolResult>;
}

/** A tool whose input is decoded with `input`: input that doesn't decode is the agent's error. */
export const agentTool = <A, I>(tool: {
  readonly name: string;
  readonly description: string;
  readonly input: Schema.Codec<A, I>;
  readonly run: (input: A) => Effect.Effect<AgentToolResult>;
}): AgentTool => ({
  name: tool.name,
  description: tool.description,
  input: Schema.toStandardSchemaV1(Schema.toStandardJSONSchemaV1(Schema.toEncoded(tool.input))),
  run: (input) =>
    Schema.decodeUnknownEffect(tool.input)(input).pipe(
      Effect.flatMap(tool.run),
      Effect.catchTag("SchemaError", (error) =>
        Effect.succeed({ text: error.message, isError: true }),
      ),
    ),
});

/** One prompt to one agent, run in `cwd` until the agent ends its turn. */
export interface AgentPrompt {
  readonly agent: CodingAgentId;
  /** The model, as the student's plan names it, such as `claude-sonnet-5-5`. */
  readonly model: string;
  readonly cwd: string;
  readonly tools: ReadonlyArray<AgentTool>;
  /** The prompt, given the names of the tools that reach the agent: an agent may not take some. */
  readonly prompt: (tools: ReadonlyArray<string>) => string;
  /** Told of each file the agent reads or edits, once per tool call, as the agent reports it. */
  readonly onActivity?: (activity: AgentActivity) => Effect.Effect<void>;
}

/**
 * Port: runs the student's own coding agents (GLOSSARY: "kodeagent") on their login and plan, one
 * prompt at a time; Kladd holds no key. The agent may do whatever it asks to: no one is there to
 * ask. Implemented in packages/infra. Test double: CodingAgentsTest in ../testing.
 */
export class CodingAgents extends Context.Service<
  CodingAgents,
  {
    /** Runs the prompt to the end of the agent's turn. Fails without the agent, its login or the model. */
    readonly run: (prompt: AgentPrompt) => Effect.Effect<void, CodingAgentFailed>;
  }
>()("kladd/core/CodingAgents") {}
