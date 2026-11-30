import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { screenshotUrl } from "@kladd/contract";
import { closedLoggingOverlay, type Screenshot, type SummaryStatus } from "@kladd/domain";
import { AsyncResult } from "effect/reactivity";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "../components/keyframery/button";
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from "../components/keyframery/code-block";
import { Trace, TraceIcon, TraceLine, TraceTitle } from "../components/keyframery/trace";
import { OverlayShell, type Side } from "../lib/OverlayShell";
import { finishLoggingAtom, pastSessionsAtom, sessionAtom } from "../session/atoms";
import { useClickThrough } from "../windows/useClickThrough";
import { type Captures, CapturesContext, Images, ImagesButton } from "./Captures";
import { copyScreenshotAtom, loggingOverlayAtom, retrySummaryAtom, summaryAtom } from "./atoms";
import { Summary } from "./Summary";

/**
 * The corner the tab sits under: the one nearest the middle of the screen, so it points into the
 * room between the overlay and the app it is beside. Core moves the window as the app moves.
 */
const useSide = (): Side => {
  const measure = (): Side => {
    // Chromium's: where the window's display starts, in the same points as screenX.
    const { screen } = window;
    const left =
      "availLeft" in screen && typeof screen.availLeft === "number" ? screen.availLeft : 0;
    return window.screenX + window.innerWidth / 2 > left + screen.availWidth / 2 ? "left" : "right";
  };
  const [side, setSide] = useState(measure);
  useEffect(() => {
    const timer = setInterval(() => setSide(measure()), 500);
    return () => clearInterval(timer);
  }, []);
  return side;
};

const Command = ({ code, title }: { readonly code: string; readonly title: string }) => (
  <CodeBlock code={code} language="bash" wrap>
    <CodeBlockHeader>
      <CodeBlockTitle>{title}</CodeBlockTitle>
      <CodeBlockCopyButton className="ms-auto" />
    </CodeBlockHeader>
    <CodeBlockContent />
  </CodeBlock>
);

/** What a failed summary says, by cause: the cause as the title, the fix to copy. */
const failure = {
  "not-installed": {
    title: "Claude Code mangler",
    label: "Terminal",
    code: () => "curl -fsSL https://claude.ai/install.sh | bash",
  },
  "not-logged-in": {
    title: "Claude Code er ikke logget inn",
    label: "Terminal",
    code: () => "claude\n/login",
  },
  other: {
    title: "Oppsummeringen stoppet",
    label: "Feilmelding",
    code: (reason: string) => reason,
  },
} as const;

/** A failed summary: what went wrong, how to fix it, and Retry. The recordings are safe either way. */
const Failed = ({
  status,
  onRetry,
}: {
  readonly status: Extract<SummaryStatus, { _tag: "Failed" }>;
  readonly onRetry: () => void;
}) => {
  const { title, label, code } = failure[status.cause];
  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-center gap-2 font-medium text-foreground">
        <svg
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden
        >
          <circle cx="8" cy="8" r="6" />
          <path d="M8 5v3.5M8 11h.01" />
        </svg>
        {title}
      </p>
      <Command code={code(status.reason)} title={label} />
      <Button size="sm" className="self-start" onClick={onRetry}>
        Prøv igjen
      </Button>
    </div>
  );
};

type Writing = Extract<SummaryStatus, { _tag: "Writing" }>;

const stepTitle = (step: Writing["steps"][number]): string => {
  switch (step._tag) {
    case "Read":
      return "Leste økta";
    case "Screenshots":
      return step.count === 1 ? "1 skjermbilde" : `${step.count} skjermbilder`;
    case "Clip":
      return `Klipp ${step.at}`;
    case "Write":
      return "Skriver";
  }
};

/**
 * While the student's own Claude Code writes the summary: what it has read, step by step, the last
 * one running, and the writing still to come.
 */
const Writing = ({ status }: { readonly status: Writing }) => {
  const last = status.steps.at(-1);
  const lines = [
    ...status.steps.map((step, i) => ({
      title: stepTitle(step),
      status: i === status.steps.length - 1 ? ("running" as const) : undefined,
    })),
    ...(last === undefined
      ? [{ title: "Leser økta", status: "running" as const }]
      : last._tag === "Write"
        ? []
        : [{ title: "Skriver", status: "pending" as const }]),
  ];
  return (
    <Trace aria-label="Claude Code skriver oppsummeringen">
      {lines.map((line, i) => (
        <TraceLine key={i} status={line.status}>
          <TraceIcon />
          <TraceTitle>{line.title}</TraceTitle>
        </TraceLine>
      ))}
    </Trace>
  );
};

/** What the overlay does when the student acts; the app's call main, the design canvas's nothing. */
export interface LoggingActions {
  readonly done: () => void;
  readonly retry: () => void;
}

const Body = ({
  status,
  shots,
  onRetry,
}: {
  readonly status: SummaryStatus | null;
  readonly shots: ReadonlyArray<Screenshot>;
  readonly onRetry: () => void;
}): ReactNode => {
  switch (status?._tag) {
    case undefined:
      return null;
    case "Writing":
      return <Writing status={status} />;
    case "Failed":
      return <Failed status={status} onRetry={onRetry} />;
    case "Written":
      return <Summary text={status.text} shots={shots} />;
  }
};

/**
 * The logging overlay as it looks: the summary (or how it is being written, or why it failed), and
 * the tab with the screenshots toggle, which swaps them in for the summary, and Done.
 */
export const LoggingOverlayView = ({
  status,
  shots,
  side,
  images,
  onImages,
  actions,
}: {
  readonly status: SummaryStatus | null;
  readonly shots: ReadonlyArray<Screenshot>;
  readonly side: Side;
  readonly images: boolean;
  readonly onImages: (on: boolean) => void;
  readonly actions: LoggingActions;
}) => (
  <OverlayShell
    side={side}
    tab={
      <>
        {shots.length > 0 && <ImagesButton shots={shots} on={images} onChange={onImages} />}
        <Button variant="primary" size="sm" onClick={actions.done}>
          Done
        </Button>
      </>
    }
  >
    {images ? (
      <Images shots={shots} />
    ) : (
      <Body status={status} shots={shots} onRetry={actions.retry} />
    )}
  </OverlayShell>
);

/**
 * LoggingOverlay (GLOSSARY: "loggeoverlegg"): the ended session's summary, which the student writes
 * their log from, beside the app they write in. It never takes keyboard focus. The log's controls
 * sit on a tab that grows out of its bottom edge, under the corner nearest the middle of the
 * screen: the screenshots toggle, which swaps them in for the summary, and Done. The window is the
 * panel and the tab's row; clicks pass through the empty part of that row.
 */
export const LoggingOverlay = () => {
  const now = useAtomValue(loggingOverlayAtom);
  const state = AsyncResult.isSuccess(now) ? now.value : closedLoggingOverlay;
  const summary = useAtomValue(summaryAtom);
  const status = AsyncResult.isSuccess(summary) ? summary.value : null;
  const opened = useAtomValue(sessionAtom);
  const session = AsyncResult.isSuccess(opened) ? opened.value : null;
  const past = useAtomValue(pastSessionsAtom);
  const shots =
    (AsyncResult.isSuccess(past) && session !== null
      ? past.value.find((p) => p.session.id === session.id)?.screenshots
      : undefined) ?? [];
  const finish = useAtomSet(finishLoggingAtom);
  const retry = useAtomSet(retrySummaryAtom);
  const copy = useAtomSet(copyScreenshotAtom);
  const [images, setImages] = useState(false);
  const side = useSide();
  useClickThrough("logging");
  const captures = useMemo(
    (): Captures => ({
      src: screenshotUrl,
      copy: (shot) => copy({ payload: { session: shot.session, id: shot.id } }),
    }),
    [copy],
  );

  // Fades in each time it opens, on the summary. Only transform and opacity animate.
  const shell = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!state.open) return;
    setImages(false);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    shell.current?.animate(
      [
        { transform: "scale(0.97)", opacity: 0 },
        { transform: "scale(1)", opacity: 1 },
      ],
      { duration: 180, easing: "cubic-bezier(0.32, 0.72, 0, 1)" },
    );
  }, [state.open]);

  return (
    <div ref={shell} className="h-screen w-screen">
      <CapturesContext value={captures}>
        <LoggingOverlayView
          status={status}
          shots={shots}
          side={side}
          images={images}
          onImages={setImages}
          actions={{
            done: () => finish({ payload: undefined }),
            retry: () => retry({ payload: undefined }),
          }}
        />
      </CapturesContext>
    </div>
  );
};
