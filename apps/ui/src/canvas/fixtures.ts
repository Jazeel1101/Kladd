import {
  type PastSession,
  Screenshot,
  ScreenshotId,
  Session,
  SessionId,
  type SummaryStatus,
} from "@kladd/domain";
import { DateTime, Schema } from "effect";

/* A believable session for the design canvas: an electrician apprentice's two-way switching. */

const svg = (body: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><rect width="320" height="200" fill="#c7c9cf"/><rect x="28" y="18" width="264" height="168" rx="8" fill="#fff"/><rect x="28" y="18" width="264" height="18" rx="8" fill="#f4f4f5"/><circle cx="40" cy="27" r="3" fill="#d4d4d8"/><circle cx="50" cy="27" r="3" fill="#d4d4d8"/><circle cx="60" cy="27" r="3" fill="#d4d4d8"/>${body}</svg>`)}`;

/** A two-way switching schematic. */
const schematic = svg(
  `<g fill="none" stroke="#27272a" stroke-width="2" stroke-linecap="round"><path d="M56 110h40M96 110l26-14M126 92h50M126 128h50M176 92l26 18M202 110h40"/><path d="M96 110l26 18" stroke-dasharray="3 4"/><circle cx="256" cy="110" r="13"/><path d="M247 101l18 18M265 101l-18 18"/></g><g fill="#27272a" font-family="Arial" font-size="11"><text x="52" y="100">L1</text><text x="100" y="146">S1</text><text x="178" y="146">S2</text></g>`,
);
/** The measurement, in the student's notes. */
const notes = svg(
  `<g font-family="Arial" fill="#27272a"><text x="46" y="62" font-size="15" font-weight="700">Isolasjon</text><text x="46" y="90" font-size="11" fill="#71717a">Fase – jord, 500 V</text><text x="46" y="128" font-size="30" font-weight="700">250 MΩ</text></g><rect x="46" y="146" width="120" height="6" rx="3" fill="#e4e4e7"/><rect x="46" y="160" width="84" height="6" rx="3" fill="#e4e4e7"/>`,
);
/** The box with the loose terminal, ringed in ink. */
const box = svg(
  `<rect x="96" y="58" width="128" height="104" rx="6" fill="#e4e4e7" stroke="#a1a1aa" stroke-width="2"/><g stroke="#52525b" stroke-width="5" stroke-linecap="round"><path d="M112 92h40M112 112h52M112 132h34"/></g><circle cx="160" cy="112" r="7" fill="#71717a"/><path d="M146 96q30-14 34 14t-30 18q-22-6-4-32" fill="none" stroke="#ff3b30" stroke-width="3.5" stroke-linecap="round"/>`,
);

const now = DateTime.makeUnsafe("2026-11-30T10:42:00Z");
const display = { x: 0, y: 0, width: 1440, height: 900 };
const sessionId = Schema.decodeSync(SessionId);
/** A fixed UUID for sample `n`'s item `i`. */
const uuid = (n: number, i: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(4, "0")}${String(i).padStart(8, "0")}`;
const screenshotId = Schema.decodeSync(ScreenshotId);

const session = (id: string, startedAt: DateTime.Utc, minutes: number, logged: boolean) =>
  new Session({
    id: sessionId(uuid(Number(id.slice(1)), 0)),
    mode: "manual",
    startedAt,
    endedAt: DateTime.add(startedAt, { minutes }),
    loggedAt: logged ? DateTime.add(startedAt, { minutes: minutes + 5 }) : null,
    pauses: [],
  });

const sources = [schematic, notes, box, notes, schematic, box];
const images = new Map<string, string>();

const shotsOf = (of: Session, count: number) =>
  Array.from({ length: count }, (_, i) => {
    const id = uuid(Number(of.id.slice(-4)), i + 1);
    images.set(id, sources[i % sources.length] ?? schematic);
    return new Screenshot({
      id: screenshotId(id),
      session: of.id,
      takenAt: DateTime.add(of.startedAt, { minutes: 4 * i }),
      display,
    });
  });

/** Where each sample screenshot's picture is. */
export const src = (shot: Screenshot): string => images.get(shot.id) ?? schematic;

const ended = session("s1", DateTime.subtract(now, { minutes: 47 }), 47, false);
export const shots = shotsOf(ended, 6);

export const past: ReadonlyArray<PastSession> = [
  { session: ended, screenshots: shots, clips: 2 },
  ...(
    [
      ["s2", "2026-11-27T12:15:00Z", 85, 3, 1],
      ["s3", "2026-11-26T09:05:00Z", 12, 0, 1],
      ["s4", "2026-11-24T13:30:00Z", 38, 5, 0],
    ] as const
  ).map(([id, at, minutes, count, clips]) => {
    const one = session(id, DateTime.makeUnsafe(at), minutes, true);
    return { session: one, screenshots: shotsOf(one, count), clips };
  }),
];

/** summary.md as the summary agent writes it (packages/domain/src/SummaryFormat.ts). */
const text = `Du koblet en trappekobling og målte isolasjonen før du satte spenning på.

## Hva gjorde jeg

- Koblet en trappekobling med to vekselbrytere (skjermbilde 1).
- Målte **250 MΩ** mellom fase og jord (skjermbilde 2).
- Strammet en løs klemme i boks 2 (skjermbilde 3).

*Hvorfor målte du isolasjonen før du satte spenning på?*

## Hva var utfordrende

- Lampen tente bare fra den ene bryteren.

*Hvordan fant du ut at det var klemmen i boks 2?*

## Hva lærte jeg

- Du brukte **trappekobling** og **isolasjonsmåling**.

*Forklar med egne ord hva isolasjonsmålingen viser.*

## Veien videre

- Koblingen er ikke tegnet inn i skjemaet ennå.

*Hva trenger du for å gjøre det ferdig neste gang?*`;

export const summaries = {
  writing: {
    _tag: "Writing",
    steps: [{ _tag: "Read" }, { _tag: "Screenshots", count: 6 }, { _tag: "Clip", at: "10:58" }],
  },
  written: { _tag: "Written", text },
  notInstalled: { _tag: "Failed", cause: "not-installed", reason: "spawn claude ENOENT" },
  notLoggedIn: { _tag: "Failed", cause: "not-logged-in", reason: "Please run /login" },
  other: { _tag: "Failed", cause: "other", reason: "Claude Code: no summary after 15 minutes" },
} satisfies Record<string, SummaryStatus>;

/** The screen as a screenshot catches it: the desktop with the writing app at F-04's place. */
export const screenImage = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 772"><rect width="1280" height="772" fill="#c7c9cf"/><rect x="300" y="36" width="680" height="560" rx="10" fill="#fff"/><rect x="300" y="36" width="680" height="32" rx="10" fill="#fafafa"/><text x="324" y="138" font-family="Arial" font-size="20" font-weight="700" fill="#27272a">Trappekobling</text><text x="324" y="176" font-family="Arial" font-size="12" fill="#71717a">Elektrofag · mandag 30. november</text><text x="324" y="206" font-family="Arial" font-size="12" fill="#27272a">I dag koblet jeg en trappekobling med to vekselbrytere.</text></svg>`,
)}`;

/** A ring of ink round the page's title, as a student draws it while ⇧ is held. */
export const inkRing = Array.from({ length: 40 }, (_, i): readonly [number, number] => {
  const a = (i / 36) * 2 * Math.PI - 0.4;
  return [392 + 92 * Math.cos(a) * (1 + i / 400), 132 + 30 * Math.sin(a)];
});
