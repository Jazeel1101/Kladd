import { assert, describe, it } from "@effect/vitest";
import { DateTime } from "effect";
import { renderOverview, segmentsOf, type OverviewInput } from "./Overview";
import { ScreenshotId } from "./Screenshot";
import { SessionId } from "./Session";
import type { ScreenshotInfo, TimelineEvent } from "./SessionFolder";

const session: OverviewInput["session"] = {
  id: SessionId.make("abc"),
  mode: "auto",
  startedAt: DateTime.makeUnsafe("2026-11-24T13:02:00Z"),
  endedAt: DateTime.makeUnsafe("2026-11-24T13:42:00Z"),
  loggedAt: null,
  pauses: [],
  appVersion: "0.1.0",
  layout: 2,
};

const start: TimelineEvent = {
  type: "start",
  t: 0,
  at: "2026-11-24T13:02:00Z",
  accessibility: true,
};
const focus = (t: number, app: string, title: string | null, url?: string): TimelineEvent => ({
  type: "focus",
  t,
  app,
  bundleId: `com.example.${app.toLowerCase()}`,
  title,
  ...(url === undefined ? {} : { url }),
});
const frame = (t: number): TimelineEvent => ({
  type: "frame",
  t,
  file: `frames/${String(t).padStart(6, "0")}.jpg`,
  reason: "change",
  ocr: null,
});

/** A 40-minute session: a robot project in VS Code, a datasheet, a Slack flicker, a break. */
const realistic: OverviewInput = {
  periodic: [],
  session,
  events: [
    start,
    focus(0, "Code", "main.c — robot"),
    frame(1),
    { type: "activity", t: 10, keys: 84, clicks: 3 },
    frame(240),
    focus(415, "Safari", "HC-SR04 datasheet", "https://cdn.example.com/HCSR04.pdf"),
    frame(416),
    focus(422, "Slack", "#elektro"),
    // Out of order: written after the Slack event that came later.
    frame(420),
    focus(426, "Safari", "HC-SR04 datasheet", "https://cdn.example.com/HCSR04.pdf"),
    focus(700, "Code", "main.c — robot"),
    frame(701),
    { type: "idle", t: 1260 },
    focus(1300, "Finder", "Downloads"),
    { type: "active", t: 1620 },
    focus(1621, "Word", "Logg uke 47.docx"),
    frame(1622),
    { type: "stop", t: 2400, at: "2026-11-24T13:42:00Z" },
  ],
  screenshots: [],
  clips: [
    {
      name: "001",
      info: {
        startedAt: DateTime.makeUnsafe("2026-11-24T13:09:10Z"),
        stoppedAt: DateTime.makeUnsafe("2026-11-24T13:11:40Z"),
        language: "no",
      },
      sound: true,
      segments: 4,
      marks: 2,
    },
    {
      name: "002",
      info: {
        startedAt: DateTime.makeUnsafe("2026-11-24T13:30:00Z"),
        stoppedAt: DateTime.makeUnsafe("2026-11-24T13:31:00Z"),
        language: null,
      },
      sound: false,
      segments: null,
      marks: 0,
    },
  ],
};

describe("segmentsOf", () => {
  it("merges flickers, ends idle on active and assigns out-of-order keyframes to their row", () => {
    const rows = segmentsOf(realistic.events).map(({ from, to, focus, idle, frames }) => ({
      from,
      to,
      app: idle ? "idle" : focus?.app,
      frames,
    }));
    assert.deepStrictEqual(rows, [
      { from: 0, to: 415, app: "Code", frames: [1, 240] },
      { from: 415, to: 700, app: "Safari", frames: [416, 420] },
      { from: 700, to: 1260, app: "Code", frames: [701] },
      { from: 1260, to: 1620, app: "idle", frames: [] },
      { from: 1620, to: 2400, app: "Word", frames: [1622] },
    ]);
  });

  it("joins a short first stretch into the row after it", () => {
    const rows = segmentsOf([start, focus(0, "Finder", null), focus(3, "Code", "x")]);
    assert.deepStrictEqual(
      rows.map((r) => [r.from, r.to, r.focus?.app]),
      [[0, 3, "Code"]],
    );
  });

  it("ends at the last event when there is no stop", () => {
    const rows = segmentsOf([start, focus(0, "Code", "x"), frame(90)]);
    assert.deepStrictEqual(
      rows.map((r) => [r.from, r.to]),
      [[0, 90]],
    );
  });
});

describe("renderOverview", () => {
  it("renders a realistic session, with its clips on the session clock", () => {
    const text = renderOverview(realistic);
    assert.include(text, "Automatic session, started");
    assert.include(text, "Duration 0:40:00 (t=0–2400). Screenshots: 0. Clips: 2.");
    assert.include(
      text,
      "| 415–700 | Safari | HC-SR04 datasheet — https://cdn.example.com/HCSR04.pdf | 000416 000420 |",
    );
    assert.include(text, "| 1260–1620 | *idle* |  |  |");
    assert.include(text, "| 001 | 430–580 | clips/001/ | yes | 4 lines | 2 |");
    assert.include(text, "| 002 | 1680–1740 | clips/002/ | no | no | 0 |");
    assert.include(text, "Missing data:\n- No sound in clip 002: no microphone permission");
    assert.notInclude(text, "Files changed");
  });

  it("puts a clip on the session clock to a tenth of a second", () => {
    const [clip] = realistic.clips;
    assert.isDefined(clip);
    const at = (iso: string) => DateTime.makeUnsafe(iso);
    const text = renderOverview({
      ...realistic,
      clips: [
        {
          ...clip,
          info: {
            ...clip.info,
            startedAt: at("2026-11-24T13:09:10.380Z"),
            stoppedAt: at("2026-11-24T13:11:40.920Z"),
          },
        },
      ],
    });
    assert.include(text, "| 001 | 430.4–580.9 |");
  });

  it("names missing data: no Accessibility, a crash, a clip cut short or not transcribed", () => {
    const [clip] = realistic.clips;
    assert.isDefined(clip);
    const text = renderOverview({
      periodic: [],
      session: { ...session, endedAt: null },
      events: [{ ...start, accessibility: false }, focus(0, "Code", null)],
      screenshots: [],
      clips: [{ ...clip, segments: null, info: { ...clip.info, stoppedAt: null } }],
    });
    assert.include(text, "Missing data:");
    assert.include(text, "without a `stop` event (a crash)");
    assert.include(text, "No Accessibility permission");
    assert.include(text, "No transcript.jsonl yet in clip 001");
    assert.include(text, "No stop time for clip 001 (a crash)");
    assert.include(text, "| 001 | 430–? |");
  });

  it("says None. without clips, and has no clip reading notes", () => {
    const text = renderOverview({ ...realistic, clips: [] });
    assert.include(text, "## Clips\n\nNone.");
    assert.notInclude(text, "marks.jsonl");
  });

  it("caps keyframes per row", () => {
    const frames = Array.from({ length: 10 }, (_, i) => frame(i * 20 + 1));
    const text = renderOverview({
      periodic: [],
      session,
      events: [start, focus(0, "Code", "x"), ...frames, { type: "stop", t: 300, at: "x" }],
      screenshots: [],
      clips: [],
    });
    assert.include(text, "000101 +4 |");
  });

  it("renders a manual session: its screenshots with focus, and no timeline or segments", () => {
    const shot = (n: number, takenAt: string, focus: ScreenshotInfo["focus"]): ScreenshotInfo => ({
      id: ScreenshotId.make(`00000000-0000-7000-8000-00000000000${n}`),
      session: session.id,
      takenAt: DateTime.makeUnsafe(takenAt),
      display: { x: 0, y: 0, width: 1440, height: 900 },
      focus,
    });
    const oneNote = {
      app: { bundleId: "com.microsoft.onenote.mac", name: "Microsoft OneNote" },
      window: null,
      title: "2IT Notatblokk",
      element: null,
      caret: null,
      selection: [
        { id: "ONMUXSectionItemView", text: "Python" },
        { id: "ONMUXPageItemView", text: "Løkker" },
      ],
    };
    const text = renderOverview({
      periodic: [],
      session: { ...session, mode: "manual" },
      events: [],
      screenshots: [
        shot(1, "2026-11-24T13:05:00Z", oneNote),
        shot(2, "2026-11-24T13:10:30Z", null),
      ],
      clips: [],
    });
    assert.include(text, "Manual session, started");
    assert.include(text, "Duration 0:40:00 (t=0–2400). Screenshots: 2. Clips: 0.");
    assert.include(
      text,
      "| 180 | screenshots/00000000-0000-7000-8000-000000000001.png | Microsoft OneNote | 2IT Notatblokk — Python — Løkker |",
    );
    assert.include(
      text,
      "| 510 | screenshots/00000000-0000-7000-8000-000000000002.png | *unknown* |  |",
    );
    assert.include(text, "No focus for 1 screenshot(s)");
    assert.notInclude(text, "## Segments");
    assert.notInclude(text, "timeline.jsonl");
    assert.notInclude(text, "a crash");
  });

  it("lists the pauses, and the duration without them", () => {
    const text = renderOverview({
      periodic: [],
      session: {
        ...session,
        mode: "manual",
        pauses: [
          {
            startedAt: DateTime.makeUnsafe("2026-11-24T13:12:00Z"),
            endedAt: DateTime.makeUnsafe("2026-11-24T13:27:00Z"),
          },
        ],
      },
      events: [],
      screenshots: [],
      clips: [],
    });
    assert.include(text, "Duration 0:40:00 (t=0–2400), 0:25:00 without pauses.");
    assert.include(text, "Paused (the student took a break");
    assert.include(text, "- t=600–1500");
  });
  it("lists the periodic screenshots, what was redacted in each, and how to read them", () => {
    const text = renderOverview({
      ...realistic,
      periodic: [
        {
          name: "screenshot-1",
          info: {
            takenAt: DateTime.makeUnsafe("2026-11-24T13:04:00Z"),
            focus: null,
            entities: ["EMAIL_ADDRESS", "PERSON"],
          },
        },
        {
          name: "screenshot-2",
          info: { takenAt: DateTime.makeUnsafe("2026-11-24T13:06:00Z"), focus: null, entities: [] },
        },
      ],
    });
    assert.include(text, "| 120 | periodic/screenshot-1/ | *unknown* | EMAIL_ADDRESS, PERSON |");
    assert.include(text, "| 240 | periodic/screenshot-2/ | *unknown* | nothing |");
    assert.include(text, "never try to recover it");
    assert.include(renderOverview(realistic), "## Periodic screenshots\n\nNone.");
  });
});
