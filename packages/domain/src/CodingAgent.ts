import { Schema } from "effect";

/** A coding agent Kladd can run (GLOSSARY: "kodeagent"), as the student installs it. */
export const CodingAgentId = Schema.Literals(["claude", "codex", "opencode"]);
export type CodingAgentId = typeof CodingAgentId.Type;

/**
 * Why a coding agent could not run, as far as Kladd can tell: its CLI is missing, it asked for a
 * login, or anything else (no such model, it crashed, it stopped early).
 */
export const AgentFailure = Schema.Literals(["not-installed", "not-logged-in", "other"]);
export type AgentFailure = typeof AgentFailure.Type;

/**
 * A coding agent could not run. `reason` is what the agent or Kladd said, verbatim. The field is
 * `failure`, not `cause`, which an Error keeps for the error it wraps.
 */
export class CodingAgentFailed extends Schema.TaggedError<
  CodingAgentFailed,
  { readonly brand: unique symbol }
>()("CodingAgentFailed", { failure: AgentFailure, reason: Schema.String }) {}

/** A file a coding agent read or edited, as it reports its tool calls: `path` is absolute. */
export interface AgentActivity {
  readonly kind: "read" | "edit";
  readonly path: string;
}
