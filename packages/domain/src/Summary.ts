import { Schema } from "effect";
import { sessionFiles } from "./SessionFolder";
import { summaryFormat } from "./SummaryFormat";

/** The summary agent could not write `summary.md`: no agent installed, not logged in, or it failed. */
export class SummaryFailed extends Schema.TaggedError<
  SummaryFailed,
  { readonly brand: unique symbol }
>()("SummaryFailed", { reason: Schema.String }) {}

/** The summary agent's instructions, for any agent: what to read and what to write. */
export const summaryInstructions = [
  "You summarize one work session of a vocational student (16–19) for their work log.",
  `The current folder is the session folder. Start with \`${sessionFiles.overview}\`: it says what the folder holds and how to read it. Other sessions are in the folder above, named by when they started. Read the \`${sessionFiles.summary}\` of the one just before this, if it has one, to see what this session continued; read the others only if you need to.`,
  "Look at every screenshot the student took and read every clip's transcript. To see a moment of a clip's video, call `frame_at` with the clip and a time, then Read the image it returns.",
  `Then write \`${sessionFiles.summary}\` in this folder, and nothing else, in this format:`,
  summaryFormat,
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
