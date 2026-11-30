import { Schema } from "effect";
import type { Mark } from "./SessionFolder";

/**
 * Ink during a clip where Kladd draws it itself (Linux; macOS draws it in its helper, Ink.swift,
 * by the same rules): hold ⇧ alone and move the pointer to draw a red stroke, which stays a moment
 * after ⇧ is let go, then fades out. Each stroke is a Mark in the clip's `marks.jsonl`.
 */

export const inkColor = "#ff3b30";
export const inkWidth = 4;
/** A point closer than this to the last one is not kept. */
const inkMinStep = 1.5;
/** A ⇧ press whose pointer moves less than this from where it began is typing, not ink. */
const inkMinSpan = 6;
/** Seconds a stroke stays after ⇧ is let go, then fades out over `inkFade` (opacity (1 - p)²). */
export const inkHold = 0.65;
export const inkFade = 0.65;

export const InkPoint = Schema.Tuple([Schema.Finite, Schema.Finite]);
export type InkPoint = typeof InkPoint.Type;

/** What the ink overlay draws, in points from the main display's top-left corner. */
export const InkFrame = Schema.Struct({
  /** The stroke being drawn, once it is ink. */
  live: Schema.NullOr(Schema.Array(InkPoint)),
  /** Strokes ⇧ was let go of, each shown from when it first appears until it has faded. */
  fading: Schema.Array(Schema.Struct({ id: Schema.Finite, points: Schema.Array(InkPoint) })),
});
export type InkFrame = typeof InkFrame.Type;

export const emptyInk: InkFrame = { live: null, fading: [] };

/** One stroke, `t` and `end` in clip seconds. */
export interface InkStroke {
  readonly t: number;
  readonly end: number;
  readonly points: ReadonlyArray<InkPoint>;
}

/** The stroke reaches `inkMinSpan` from where it began. */
export const isInk = ({ points }: InkStroke): boolean => {
  const first = points[0];
  return (
    first !== undefined &&
    points.some(([x, y]) => Math.hypot(x - first[0], y - first[1]) >= inkMinSpan)
  );
};

/** A line of marks.jsonl: seconds to the millisecond, points to whole points. */
export const markOf = (stroke: InkStroke): Mark => ({
  t: Math.round(stroke.t * 1000) / 1000,
  end: Math.round(stroke.end * 1000) / 1000,
  points: stroke.points.map(([x, y]) => [Math.round(x), Math.round(y)] as const),
});

/** ⇧ and the pointer, as strokes. */
export interface InkInput {
  readonly live: InkStroke | null;
  /** ⇧ is held with ⌘, ⌃, ⌥ or ⊞ (⌥⇧C stops the clip): no ink until ⇧ is let go. */
  readonly chord: boolean;
  /** The pill's Annotate is on: draws as if ⇧ were held. ⌘, ⌃, ⌥ or ⊞ still pause it while held. */
  readonly annotating: boolean;
}

export const noInk: InkInput = { live: null, chord: false, annotating: false };

/**
 * One poll of ⇧ and the pointer; `point` is null off the main display. Returns the input after it
 * and a stroke that just finished. ⇧ alone draws; once another modifier joins, nothing draws until
 * ⇧ is let go, so letting go of ⌥ first doesn't start a stroke.
 */
export const pollInk = (
  input: InkInput,
  poll: {
    readonly shift: boolean;
    readonly otherModifiers: boolean;
    readonly point: InkPoint | null;
    readonly at: number;
  },
): readonly [InkInput, InkStroke | null] => {
  const { annotating } = input;
  const held = poll.shift || (annotating && poll.otherModifiers);
  const chord = held && (input.chord || poll.otherModifiers);
  if (!(poll.shift || annotating) || chord || poll.point === null) {
    return [{ live: null, chord, annotating }, finishInk(input)];
  }
  const [x, y] = poll.point;
  const live = input.live ?? { t: poll.at, end: poll.at, points: [] };
  const last = live.points.at(-1);
  const kept = last === undefined || Math.hypot(x - last[0], y - last[1]) >= inkMinStep;
  return [
    {
      live: kept ? { t: live.t, end: poll.at, points: [...live.points, poll.point] } : live,
      chord,
      annotating,
    },
    null,
  ];
};

/** The live stroke, if it is ink: what ⇧ let go, or a clip that stops, leaves. */
export const finishInk = (input: InkInput): InkStroke | null =>
  input.live !== null && isInk(input.live) ? input.live : null;
