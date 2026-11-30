import { DateTime, Schema } from "effect";
import { type AgentActivity, AgentFailure, type CodingAgentId } from "./CodingAgent";
import { clipsFolder, sessionFiles } from "./SessionFolder";
import { summaryFormat } from "./SummaryFormat";

/** The summary agent could not write `summary.md`: no agent installed, not logged in, or it failed. */
export class SummaryFailed extends Schema.TaggedError<
  SummaryFailed,
  { readonly brand: unique symbol }
>()("SummaryFailed", { failure: AgentFailure, reason: Schema.String }) {}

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
    `The current folder is the session folder. Start with \`${sessionFiles.overview}\`: it says what the folder holds and how to read it. Other sessions are in the folder above, named by when they started. Read the \`${sessionFiles.summary}\` of the one just before this, if it has one, to see what this session continued; read the others only if you need to.`,
    `Look at every screenshot the student took and read every clip's transcript.${frames ? " To see a moment of a clip's video, call `frame_at` with the clip and a time, then read the image it returns." : ""}`,
    `Then write \`${sessionFiles.summary}\` in this folder, and nothing else, in this format:`,
    summaryFormat,
  ].join("\n\n");

/**
 * One step of the summary agent's work (GLOSSARY: "oppsummeringssteg"), as the logging overlay
 * shows it: it read `overview.md`, looked at `count` screenshots in a row, read a clip that started
 * at `at` ("HH:MM", the Mac's local time), or is writing `summary.md`.
 */
export const SummaryStep = Schema.Union([
  Schema.TaggedStruct("Read", {}),
  Schema.TaggedStruct("Screenshots", { count: Schema.Number }),
  Schema.TaggedStruct("Clip", { at: Schema.String }),
  Schema.TaggedStruct("Write", {}),
]);
export type SummaryStep = typeof SummaryStep.Type;

const pad = (n: number) => String(n).padStart(2, "0");

/** A clip's start as its Clip step shows it, "HH:MM" in the zone it is in (the Mac's local time). */
export const clipStepAt = (startedAt: DateTime.Zoned): string => {
  const parts = DateTime.toParts(startedAt);
  return `${pad(parts.hour)}:${pad(parts.minute)}`;
};

/**
 * The summary agent's steps after it read or edited a file: `folder` is the session folder, and
 * `clips` each clip's Clip `at` by its folder name. A file outside the folder, or one no step
 * names, changes nothing; screenshots read in a row are one step, as is one clip's files.
 */
export const nextSteps = (
  steps: ReadonlyArray<SummaryStep>,
  activity: AgentActivity,
  folder: string,
  clips: Readonly<Record<string, string>>,
): ReadonlyArray<SummaryStep> => {
  if (!activity.path.startsWith(`${folder}/`)) return steps;
  const [top = "", name = "", ...rest] = activity.path.slice(folder.length + 1).split("/");
  const last = steps.at(-1);
  const step = ((): SummaryStep | null => {
    if (activity.kind === "edit") return top === sessionFiles.summary ? { _tag: "Write" } : null;
    if (top === sessionFiles.overview) return { _tag: "Read" };
    if (top === sessionFiles.screenshots && name.endsWith(".png")) {
      return { _tag: "Screenshots", count: last?._tag === "Screenshots" ? last.count + 1 : 1 };
    }
    const at = clips[name];
    return top === clipsFolder && rest.length > 0 && at !== undefined ? { _tag: "Clip", at } : null;
  })();
  if (step === null) return steps;
  if (step._tag === "Screenshots" && last?._tag === "Screenshots") {
    return [...steps.slice(0, -1), step];
  }
  if (
    step._tag === "Clip" ? last?._tag === "Clip" && last.at === step.at : last?._tag === step._tag
  ) {
    return steps;
  }
  return [...steps, step];
};

/**
 * The open session's summary (GLOSSARY: "oppsummering") as the logging overlay shows it: being
 * written, written with the text of `summary.md`, or failed, so the student logs without one or
 * retries. A failure says why (`cause`) and what the agent said (`reason`, verbatim).
 */
export const SummaryStatus = Schema.Union([
  Schema.TaggedStruct("Writing", { steps: Schema.Array(SummaryStep) }),
  Schema.TaggedStruct("Written", { text: Schema.String }),
  Schema.TaggedStruct("Failed", { cause: AgentFailure, reason: Schema.String }),
]);
export type SummaryStatus = typeof SummaryStatus.Type;
