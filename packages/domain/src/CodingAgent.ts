import { Schema } from "effect";

/** A coding agent Kladd can run (GLOSSARY: "kodeagent"), as the student installs it. */
export const CodingAgentId = Schema.Literals(["claude", "codex", "opencode"]);
export type CodingAgentId = typeof CodingAgentId.Type;

/** A coding agent could not run: not installed, not logged in, no such model, or it failed. */
export class CodingAgentFailed extends Schema.TaggedError<
  CodingAgentFailed,
  { readonly brand: unique symbol }
>()("CodingAgentFailed", { reason: Schema.String }) {}
