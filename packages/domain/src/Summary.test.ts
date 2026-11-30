import { assert, describe, it } from "@effect/vitest";
import { DateTime } from "effect";
import type { AgentActivity } from "./CodingAgent";
import { type SummaryStep, clipStepAt, nextSteps } from "./Summary";

const folder = "/data/sessions/2026-11-30_1040_abc";
const clips = { "001": "10:58", "002": "11:20" };
const read = (path: string): AgentActivity => ({ kind: "read", path: `${folder}/${path}` });

const fold = (activities: ReadonlyArray<AgentActivity>) =>
  activities.reduce<ReadonlyArray<SummaryStep>>(
    (steps, activity) => nextSteps(steps, activity, folder, clips),
    [],
  );

describe("nextSteps", () => {
  it("folds the agent's reads and writes into steps, in order", () => {
    assert.deepStrictEqual(
      fold([
        read("overview.md"),
        read("screenshots/a.png"),
        read("screenshots/b.png"),
        read("clips/001/transcript.jsonl"),
        read("clips/001/frames/12.0.jpg"),
        { kind: "edit", path: `${folder}/summary.md` },
        { kind: "edit", path: `${folder}/summary.md` },
      ]),
      [
        { _tag: "Read" },
        { _tag: "Screenshots", count: 2 },
        { _tag: "Clip", at: "10:58" },
        { _tag: "Write" },
      ],
    );
  });

  it("starts a new step when the agent comes back to screenshots or moves to another clip", () => {
    assert.deepStrictEqual(
      fold([
        read("screenshots/a.png"),
        read("clips/001/transcript.jsonl"),
        read("clips/002/transcript.jsonl"),
        read("screenshots/b.png"),
      ]),
      [
        { _tag: "Screenshots", count: 1 },
        { _tag: "Clip", at: "10:58" },
        { _tag: "Clip", at: "11:20" },
        { _tag: "Screenshots", count: 1 },
      ],
    );
  });

  it("ignores files outside the folder and files no step names", () => {
    assert.deepStrictEqual(
      fold([
        { kind: "read", path: "/data/sessions/2026-11-29_0900_xyz/summary.md" },
        { kind: "read", path: `${folder}x/overview.md` },
        read("session.json"),
        read("screenshots/a.json"),
        read("clips/009/transcript.jsonl"),
        read("clips/001"),
        { kind: "edit", path: `${folder}/overview.md` },
      ]),
      [],
    );
  });
});

describe("clipStepAt", () => {
  it("is the clip's start as HH:MM in its zone", () => {
    const startedAt = DateTime.makeZonedUnsafe("2026-11-30T09:58:30Z", { timeZone: "Europe/Oslo" });
    assert.strictEqual(clipStepAt(startedAt), "10:58");
  });
});
