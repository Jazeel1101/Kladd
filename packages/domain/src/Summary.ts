import { Schema } from "effect";
import type { CodingAgentId } from "./CodingAgent";
import { sessionFiles } from "./SessionFolder";

/** The summary agent could not write `summary.md`: no agent installed, not logged in, or it failed. */
export class SummaryFailed extends Schema.TaggedError<
  SummaryFailed,
  { readonly brand: unique symbol }
>()("SummaryFailed", { reason: Schema.String }) {}

/** The coding agent and model that write the summary: on the student's plan, good with images. */
export const summaryAgent: { readonly agent: CodingAgentId; readonly model: string } = {
  agent: "claude",
  model: "claude-sonnet-5-5",
};

/**
 * The summary agent's instructions, for any agent: what to read and what to write. `frames` says
 * whether it has `frame_at`.
 */
export const summaryInstructions = (frames: boolean) =>
  [
    "You summarize one work session of a vocational student (16–19) for their work log.",
    `The current folder is the session folder. Start with \`${sessionFiles.overview}\`: it says what the folder holds and how to read it. Other sessions are in the folder above; read them only to see what came before.`,
    `Look at every screenshot the student took and read every clip's transcript.${frames ? " To see a moment of a clip's video, call `frame_at` with the clip and a time, then read the image it returns." : ""}`,
    `Then write \`${sessionFiles.summary}\` in this folder, and nothing else: what the student worked on, in order, with the times (session \`t\`) and the files you saw it in, so they can write their log from it. Stick to what the folder shows; do not guess.`,
    "Write in the language the student speaks in the clips, or else the language on their screen. If that is unclear, write Norwegian bokmål.",
  ].join("\n\n");

/**
 * The open session's summary (GLOSSARY: "oppsummering") as the logging overlay shows it: being
 * written, written with the text of `summary.md`, or failed, so the student logs without one.
 */
export const SummaryStatus = Schema.Union([
  Schema.TaggedStruct("Writing", {}),
  Schema.TaggedStruct("Written", { text: Schema.String }),
  Schema.TaggedStruct("Failed", {}),
]);
export type SummaryStatus = typeof SummaryStatus.Type;
