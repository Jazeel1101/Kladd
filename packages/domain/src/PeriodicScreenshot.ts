import { Duration, Schema } from "effect";
import { FocusSnapshot, emptyFocus } from "./Focus";

/**
 * Periodic screenshots (GLOSSARY: "periodisk skjermbilde"): every `periodicInterval` an active,
 * unpaused session saves the main display, its sensitive text redacted, in the session folder's
 * `periodic/` (sessionFiles.periodic), one folder per screenshot named by periodicName. The student
 * never sees them happen: no flight, no tray, no error.
 */
export const periodicInterval = Duration.minutes(2);

/** The folder name of a session's nth periodic screenshot, from 1: 3 -> "screenshot-3". */
export const periodicName = (n: number): string => `screenshot-${n}`;

/** The n of a periodicName, or null for any other name. */
export const periodicNumber = (name: string): number | null => {
  const match = /^screenshot-([1-9]\d*)$/.exec(name);
  return match === null ? null : Number(match[1]);
};

/** The files of one periodic screenshot's folder; written only once it is redacted. */
export const periodicFiles = {
  /** PeriodicInfo. */
  info: "shot.json",
  /** The main display, a black box over every word of a sensitive span. */
  image: "screen.png",
  /** Its OCR text, one line per OCR line, each sensitive span replaced by `<ENTITY>`. */
  text: "text.txt",
} as const;

/** `shot.json`: when the periodic screenshot was taken, where the student was, and what was redacted. */
export const PeriodicInfo = Schema.Struct({
  takenAt: Schema.DateTimeUtc,
  /** periodicFocus: the app only. Null when focus could not be read. */
  focus: Schema.NullOr(FocusSnapshot),
  /** The entity types redacted, such as "PERSON"; empty when nothing was. */
  entities: Schema.Array(Schema.String),
});
export type PeriodicInfo = typeof PeriodicInfo.Type;

/**
 * Focus as a periodic screenshot keeps it: the app and its window's frame. The title and selected
 * rows are text Presidio never sees, so they could hold what the screenshot's redaction removed.
 */
export const periodicFocus = (focus: FocusSnapshot): FocusSnapshot => ({
  ...emptyFocus,
  app: focus.app,
  window: focus.window,
});

/** One word OCR read in a screenshot, its box in the image's pixels from the top-left corner. */
export const OcrWord = Schema.Struct({
  text: Schema.String,
  /** Words with the same `line` are one line of text, in reading order. */
  line: Schema.Finite,
  x: Schema.Finite,
  y: Schema.Finite,
  width: Schema.Finite,
  height: Schema.Finite,
});
export type OcrWord = typeof OcrWord.Type;

/** What redacting a screenshot left of its text. */
export const Redaction = Schema.Struct({
  /** As periodicFiles.text. */
  text: Schema.String,
  entities: Schema.Array(Schema.String),
});
export type Redaction = typeof Redaction.Type;

/** OCR could not read a screenshot: no tool, a helper that failed, output that didn't decode. */
export class TextRecognitionFailed extends Schema.TaggedError<
  TextRecognitionFailed,
  { readonly brand: unique symbol }
>()("TextRecognitionFailed", { reason: Schema.String }) {}

/** A screenshot could not be redacted, so it is not kept. */
export class RedactionFailed extends Schema.TaggedError<
  RedactionFailed,
  { readonly brand: unique symbol }
>()("RedactionFailed", { reason: Schema.String }) {}
