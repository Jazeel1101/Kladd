import {
  type MenuState,
  type SummaryStatus,
  captureErrorMessage,
  landingIn,
  sessionAlreadyOpenMessage,
} from "@kladd/domain";
import { type ReactNode, useEffect, useState } from "react";
import { PastSessionsView } from "../expanded/ExpandedView";
import type { Side } from "../lib/OverlayShell";
import { type Captures, CapturesContext } from "../logging/Captures";
import { LoggingOverlayView } from "../logging/LoggingOverlay";
import { InkView } from "../ink/InkCanvas";
import { capsule, capsuleSlot } from "../pill/capsule";
import { PillView, type View } from "../pill/RecordingPill";
import { FlightView } from "../screenshot/ScreenshotFlight";
import { Settings } from "../settings/Settings";
import { Cover } from "./Cover";
import { Desktop, ErrorBox, MenuBar, WritingApp } from "./Desktop";
import { inkRing, past, screenImage, shots, src, summaries } from "./fixtures";

/**
 * Every state on the design canvas (Doop), drawn by the app's own components from the samples in
 * fixtures.ts. `pnpm canvas` pushes them (apps/ui/scripts/canvas.ts); a state changes here, never
 * on the canvas by hand.
 */
export interface Frame {
  readonly page: string;
  readonly code: string;
  readonly name: string;
  /** The stage under the frame's title strip, in points. */
  readonly size: readonly [number, number];
  readonly render: () => ReactNode;
  /** Shown as it is, without the title strip (the cover). */
  readonly bare?: boolean;
}

const nothing = () => {};
const captures = (pinned?: Captures["pinned"]): Captures => ({
  src,
  copy: nothing,
  ...(pinned === undefined ? {} : { pinned }),
});

/** The logging overlay with the samples; its images toggle works. */
const Overlay = ({
  status,
  side = "left",
  images = false,
  pinned,
}: {
  readonly status: SummaryStatus;
  readonly side?: Side;
  readonly images?: boolean;
  readonly pinned?: Captures["pinned"];
}) => {
  const [on, setOn] = useState(images);
  return (
    <CapturesContext value={captures(pinned)}>
      <LoggingOverlayView
        status={status}
        shots={shots}
        side={side}
        images={on}
        onImages={setOn}
        actions={{ done: nothing, retry: nothing }}
      />
    </CapturesContext>
  );
};

const Pill = ({ view, annotate = false }: { readonly view: View; readonly annotate?: boolean }) => (
  <PillView
    view={view}
    time="23:42"
    clipTime="0:12"
    annotate={annotate}
    onAnnotate={nothing}
    onFinish={nothing}
  />
);

const closed = { overlayOpen: false, pastOpen: false };
const menu = (session: MenuState["session"], open: Partial<typeof closed> = {}): MenuState => ({
  session,
  ...closed,
  ...open,
});

const overlayStage = [460, 500] as const;
const pillStage = [640, 150] as const;
const barStage = [640, 84] as const;
const menuStage = [640, 400] as const;
const screen = [1280, 800] as const;

/** The pill where the app puts it: under the menu bar, top centre. */
const PillOnScreen = ({ view }: { readonly view: View }) => (
  <div className="absolute left-1/2 -translate-x-1/2" style={{ top: capsule.top }}>
    <Pill view={view} />
  </div>
);

const second = shots[1];

/** Plays its children again every `every` ms: an animation on the canvas, on a loop. */
const Replay = ({ every, children }: { readonly every: number; readonly children: ReactNode }) => {
  const [run, setRun] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setRun((n) => n + 1), every);
    return () => clearInterval(timer);
  }, [every]);
  return (
    <div key={run} className="absolute inset-0">
      {children}
    </div>
  );
};

/** The pill window where main opens it: top centre of the screen, under the menu bar. */
const pillWindow = { x: (screen[0] - 560) / 2, y: 0, width: 560, height: 240 };
const desktop = { x: 0, y: 0, width: screen[0], height: screen[1] - 28 };
const shot = shots[0];
const flight =
  shot === undefined
    ? null
    : { screenshot: shot, from: desktop, to: landingIn(capsuleSlot(pillWindow), desktop) };

const Scene = ({ children }: { readonly children?: ReactNode }) => (
  <Desktop recording>
    <WritingApp className="top-16 left-[300px] h-[560px] w-[680px]" />
    {children}
  </Desktop>
);

const states: ReadonlyArray<Frame> = [
  // 01: a session, start to log.
  ...(
    [
      [
        "F-01",
        "Between sessions",
        () => (
          <Desktop recording={false}>
            <WritingApp className="top-16 left-[300px] h-[560px] w-[680px]" />
          </Desktop>
        ),
      ],
      [
        "F-02",
        "Start a session",
        () => (
          <Desktop recording={false} menu={menu({ _tag: "None" })}>
            <WritingApp className="top-16 left-[300px] h-[560px] w-[680px]" />
          </Desktop>
        ),
      ],
      [
        "F-03",
        "Recording, quietly",
        () => (
          <Desktop recording>
            <WritingApp className="top-16 left-[300px] h-[560px] w-[680px]" />
          </Desktop>
        ),
      ],
      [
        "F-04",
        "A screenshot lands",
        () => (
          <Desktop recording>
            <WritingApp className="top-16 left-[300px] h-[560px] w-[680px]" />
            <PillOnScreen view="compact" />
          </Desktop>
        ),
      ],
      [
        "F-05",
        "Record a clip",
        () => (
          <Desktop recording>
            <WritingApp className="top-16 left-[300px] h-[560px] w-[680px]" />
            <PillOnScreen view="clip" />
          </Desktop>
        ),
      ],
      [
        "F-06",
        "Pause",
        () => (
          <Desktop recording={false} menu={menu({ _tag: "Paused", at: "23:42" })}>
            <WritingApp className="top-16 left-[300px] h-[560px] w-[680px]" />
          </Desktop>
        ),
      ],
      [
        "F-07",
        "End: the summary is written",
        () => (
          <Desktop recording={false}>
            <WritingApp className="top-16 left-[120px] h-[560px] w-[680px]" />
            <div className="absolute top-16 left-[820px]">
              <Overlay status={summaries.writing} />
            </div>
          </Desktop>
        ),
      ],
      [
        "F-08",
        "Write the log, then Done",
        () => (
          <Desktop recording={false}>
            <WritingApp className="top-16 left-[120px] h-[560px] w-[680px]" />
            <div className="absolute top-16 left-[820px]">
              <Overlay status={summaries.written} />
            </div>
          </Desktop>
        ),
      ],
      [
        "F-09",
        "Overlay left of the app",
        () => (
          <Desktop recording={false}>
            <WritingApp className="top-16 left-[480px] h-[560px] w-[680px]" />
            <div className="absolute top-16 left-[160px]">
              <Overlay status={summaries.written} side="right" />
            </div>
          </Desktop>
        ),
      ],
    ] as const
  ).map(([code, name, render]) => ({ page: "01 App flow", code, name, size: screen, render })),

  // 02: the menu bar item and its menu.
  {
    page: "02 Menu bar",
    code: "M-01",
    name: "Item · idle",
    size: barStage,
    render: () => <Desktop recording={false} />,
  },
  {
    page: "02 Menu bar",
    code: "M-02",
    name: "Item · recording",
    size: barStage,
    render: () => <Desktop recording />,
  },
  ...(
    [
      ["M-03", "Menu · between sessions", false, menu({ _tag: "None" })],
      ["M-04", "Menu · recording", true, menu({ _tag: "Recording", clip: false })],
      ["M-05", "Menu · clip recording", true, menu({ _tag: "Recording", clip: true })],
      ["M-06", "Menu · paused", false, menu({ _tag: "Paused", at: "23:42" })],
      ["M-07", "Menu · logging", false, menu({ _tag: "Logging" }, { overlayOpen: true })],
      ["M-08", "Menu · past sessions open", false, menu({ _tag: "None" }, { pastOpen: true })],
    ] as const
  ).map(([code, name, recording, state]) => ({
    page: "02 Menu bar",
    code,
    name,
    size: menuStage,
    render: () => <Desktop recording={recording} menu={state} />,
  })),

  ...(
    [
      [
        "E-01",
        "Error · no screen permission",
        captureErrorMessage("ScreenCapturePermissionDenied", "start the session"),
      ],
      [
        "E-02",
        "Error · capture failed",
        captureErrorMessage("ScreenCaptureFailed", "take the screenshot"),
      ],
      ["E-03", "Error · session already open", sessionAlreadyOpenMessage],
    ] as const
  ).map(([code, name, message]) => ({
    page: "02 Menu bar",
    code,
    name,
    size: menuStage,
    render: () => (
      <Desktop recording={false}>
        <ErrorBox message={message} />
      </Desktop>
    ),
  })),

  // 03: the pill.
  ...(
    [
      ["P-01", "Hidden", "hidden", false],
      ["P-02", "A screenshot lands", "compact", false],
      ["P-03", "Clip", "clip", false],
      ["P-04", "Clip · annotating", "clip", true],
    ] as const
  ).map(([code, name, view, annotate]) => ({
    page: "03 Pill",
    code,
    name,
    size: pillStage,
    render: () => (
      <div className="flex size-full flex-col bg-[#c7c9cf]">
        <MenuBar recording />
        <div className="flex justify-center pt-1.5">
          <Pill view={view} annotate={annotate} />
        </div>
      </div>
    ),
  })),

  // 04: a screenshot flies into the pill; a clip, drawn on with ⇧.
  ...(
    [
      [
        "S-01",
        "A screenshot flies in",
        () => (
          <Scene>
            <PillOnScreen view="compact" />
            <Replay every={2600}>
              <FlightView flight={flight} src={() => screenImage} onLand={nothing} />
            </Replay>
          </Scene>
        ),
      ],
      [
        "C-01",
        "A clip records",
        () => (
          <Scene>
            <PillOnScreen view="clip" />
          </Scene>
        ),
      ],
      [
        "C-02",
        "Drawing, ⇧ held",
        () => (
          <Scene>
            <InkView frame={{ live: inkRing, fading: [] }} />
            <PillOnScreen view="clip" />
          </Scene>
        ),
      ],
      [
        "C-03",
        "The ink fades",
        () => (
          <Scene>
            <Replay every={2600}>
              <InkView frame={{ live: null, fading: [{ id: 1, points: inkRing }] }} />
            </Replay>
            <PillOnScreen view="clip" />
          </Scene>
        ),
      ],
    ] as const
  ).map(([code, name, render]) => ({
    page: "04 Screenshot & clip",
    code,
    name,
    size: screen,
    render,
  })),

  // 05: the logging overlay.
  ...(
    [
      ["L-01", "Writing", () => <Overlay status={summaries.writing} />],
      ["L-02", "Summary", () => <Overlay status={summaries.written} />],
      ["L-03", "Failed · not installed", () => <Overlay status={summaries.notInstalled} />],
      ["L-04", "Failed · not logged in", () => <Overlay status={summaries.notLoggedIn} />],
      ["L-05", "Failed · other", () => <Overlay status={summaries.other} />],
      ["L-06", "Images", () => <Overlay status={summaries.written} images />],
      [
        "L-07",
        "Image · hover",
        () => (
          <Overlay
            status={summaries.written}
            images
            {...(second === undefined
              ? {}
              : { pinned: { id: second.id, state: "hover" as const } })}
          />
        ),
      ],
      [
        "L-08",
        "Image · copied",
        () => (
          <Overlay
            status={summaries.written}
            images
            {...(second === undefined
              ? {}
              : { pinned: { id: second.id, state: "copied" as const } })}
          />
        ),
      ],
      ["L-09", "Tab · right", () => <Overlay status={summaries.written} side="right" />],
    ] as const
  ).map(([code, name, render]) => ({
    page: "05 Logging overlay",
    code,
    name,
    size: overlayStage,
    render: () => (
      <div className="flex size-full items-center justify-center bg-[#c7c9cf]">{render()}</div>
    ),
  })),

  // 06: past sessions and Settings.
  ...(
    [
      ["X-01", "Past sessions · empty", () => <PastSessionsView past={[]} />],
      ["X-02", "Past sessions · list", () => <PastSessionsView past={past} />],
      [
        "X-03",
        "Settings",
        () => (
          <div className="h-[300px] w-[420px] overflow-hidden rounded-[10px]">
            <Settings />
          </div>
        ),
      ],
    ] as const
  ).map(([code, name, render]) => ({
    page: "06 Past sessions & settings",
    code,
    name,
    size: overlayStage,
    render: () => (
      <CapturesContext value={captures()}>
        <div className="flex size-full items-center justify-center bg-[#c7c9cf]">{render()}</div>
      </CapturesContext>
    ),
  })),
];

export const frames: ReadonlyArray<Frame> = [
  {
    page: "Cover",
    code: "A-00",
    name: "Cover",
    size: [1600, 1000],
    bare: true,
    render: () => (
      <Cover
        pages={[...new Set(states.map((frame) => frame.page))]}
        pills={
          <>
            <Pill view="compact" />
            <Pill view="clip" />
          </>
        }
      />
    ),
  },
  ...states,
];
