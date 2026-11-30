import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { screenshotUrl } from "@kladd/contract";
import {
  clock,
  elapsed,
  sessionState,
  type Rect,
  type ScreenshotFlight,
  type Session,
} from "@kladd/domain";
import { DateTime } from "effect";
import { AsyncResult } from "effect/reactivity";
import {
  type CSSProperties,
  type ReactNode,
  type Ref,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button } from "../components/keyframery/button";
import { Kbd } from "../components/keyframery/kbd";
import { Toggle } from "../components/keyframery/toggle";
import { cn } from "../lib/cn";
import { screenshotTrayAtom } from "../screenshot/atoms";
import {
  annotateAtom,
  clipAtom,
  sessionAtom,
  setAnnotateAtom,
  toggleClipAtom,
} from "../session/atoms";
import { useClickThrough } from "../windows/useClickThrough";
import { openMenuAtom, setPillSizeAtom, setScreenshotSlotAtom } from "./atoms";
import { capsule, capsuleSlot, pillSize } from "./capsule";

/** A beat with a landed screenshot under the capsule before it drops in. */
const HOLD = 500;
const DROP = 360;
/** Room inside the capsule around its chips. */
const inset = 4;

/** Re-renders every second while `active`. */
const useNow = (active: boolean): DateTime.Utc => {
  const [now, setNow] = useState(DateTime.nowUnsafe);
  useEffect(() => {
    if (!active) return;
    setNow(DateTime.nowUnsafe());
    const timer = setInterval(() => setNow(DateTime.nowUnsafe()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
};

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The pill window on screen. Main opens it once and never moves it. */
const windowRect = (): Rect => ({
  x: window.screenX,
  y: window.screenY,
  width: window.innerWidth,
  height: window.innerHeight,
});

/** A neutral record icon and a time: a ring with a dot that pulses while a clip records. */
const Lead = ({ time, live }: { readonly time: string; readonly live: boolean }) => (
  <span className="flex h-7 shrink-0 items-center gap-1.5 px-1.5 text-[13px] font-medium text-foreground tabular-nums">
    <svg viewBox="0 0 16 16" className="size-3.5 text-foreground/85" aria-hidden>
      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.25" />
      <circle
        cx="8"
        cy="8"
        r="2.75"
        fill="currentColor"
        className={cn(live && "motion-safe:animate-pulse")}
      />
    </svg>
    {time}
  </span>
);

/**
 * What the capsule shows, from the session and its clip. Kladd is menu bar first: the menu bar
 * item shows a session records, so the capsule shows only while a clip records and while a
 * screenshot drops in. Logging mode's controls are on the logging overlay.
 */
export type View = "hidden" | "compact" | "clip";

const viewOf = (session: Session | null, clipping: boolean, landing: boolean): View => {
  if (session === null || sessionState(session) !== "active") return "hidden";
  if (clipping) return "clip";
  return landing ? "compact" : "hidden";
};

/**
 * A landed ⌃⇧C screenshot: where the flight window left it, under the capsule, which the pill draws
 * in its place (main hides the flight window a moment later, `Screenshots.land`), holds a beat,
 * then drops into the capsule.
 */
const useLanding = () => {
  const tray = useAtomValue(screenshotTrayAtom);
  const flying = AsyncResult.isSuccess(tray) ? tray.value.flying : null;
  const [flight, setFlight] = useState<ScreenshotFlight | null>(null);
  const [phase, setPhase] = useState<"flying" | "landed" | "dropping" | null>(null);
  if (flying !== null && flying.screenshot.id !== flight?.screenshot.id) {
    setFlight(flying);
    setPhase(reducedMotion() ? null : "flying");
  } else if (flying === null && phase === "flying") {
    setPhase("landed");
  }

  const url = flight === null ? null : screenshotUrl(flight.screenshot);
  // Decoded while it flies, so it shows the moment it lands.
  useEffect(() => {
    if (url === null) return;
    const preload = new Image();
    preload.src = url;
    preload.decode().then(
      () => {},
      () => {},
    );
  }, [url]);

  useEffect(() => {
    if (phase === "landed") {
      const timer = setTimeout(() => setPhase("dropping"), HOLD);
      return () => clearTimeout(timer);
    }
    if (phase === "dropping") {
      const timer = setTimeout(() => setPhase(null), DROP);
      return () => clearTimeout(timer);
    }
  }, [phase]);

  const to = flight?.to;
  const shown = phase === "landed" || phase === "dropping";
  return {
    busy: phase !== null,
    /** The screenshot that just landed, for the capsule to light up as it takes it. */
    landed: phase === "landed" ? (flight?.screenshot.id ?? null) : null,
    image:
      !shown || to === undefined || url === null
        ? null
        : {
            url,
            dropping: phase === "dropping",
            rect: { ...to, x: to.x - window.screenX, y: to.y - window.screenY },
          },
  };
};

/**
 * The capsule as it looks: nothing, the time while a screenshot lands, or a clip with its time,
 * Annotate (pressed while the pointer draws without ⇧) and Finish. It springs to the width of what it holds and reports it (`onWidth`).
 */
export const PillView = ({
  ref,
  view,
  time,
  clipTime,
  annotate,
  onAnnotate,
  onFinish,
  onWidth,
  className,
  style,
}: {
  readonly ref?: Ref<HTMLDivElement>;
  readonly view: View;
  readonly time: string;
  readonly clipTime: string;
  readonly annotate: boolean;
  readonly onAnnotate: (on: boolean) => void;
  readonly onFinish: () => void;
  readonly onWidth?: (width: number) => void;
  readonly className?: string;
  readonly style?: CSSProperties;
}) => {
  const content = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number>(capsule.height);
  useLayoutEffect(() => {
    const element = content.current;
    if (element === null) return;
    const measure = () => {
      const next = Math.max(capsule.height - 2, element.offsetWidth + 2 * inset + 2);
      setWidth(next);
      onWidth?.(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [view, onWidth]);

  const body: Record<View, ReactNode> = {
    hidden: null,
    compact: <Lead time={time} live={false} />,
    clip: (
      <>
        <Lead time={clipTime} live />
        <Toggle
          size="sm"
          pressed={annotate}
          onPressedChange={onAnnotate}
          title="Draw on the clip with the pointer, or hold ⇧"
          className="h-7 text-[13px]"
        >
          Annotate
          <Kbd className="h-5 min-w-5 text-[11px]">⇧</Kbd>
        </Toggle>
        <Button variant="primary" size="sm" title="Finish the clip (⌥⇧C)" onClick={onFinish}>
          Finish
        </Button>
      </>
    ),
  };
  const hidden = view === "hidden";
  return (
    <div
      ref={ref}
      data-hit={hidden ? undefined : true}
      aria-hidden={hidden}
      className={cn(
        "flex items-center overflow-hidden border border-border bg-card [--button-radius:14px]",
        "transition-[width,opacity,scale,filter] duration-[420ms] ease-[cubic-bezier(0.34,1.4,0.64,1)]",
        "shadow-[0_6px_18px_rgb(0_0_0/0.35)]",
        hidden ? "pointer-events-none scale-[0.94] opacity-0 blur-[4px]" : "pointer-events-auto",
        className,
      )}
      style={{
        ...style,
        height: capsule.height,
        width,
        borderRadius: capsule.radius,
        padding: inset,
      }}
    >
      <div
        ref={content}
        key={view}
        className="flex h-full w-max shrink-0 items-center gap-1 transition-opacity duration-200 starting:opacity-0"
      >
        {body[view]}
      </div>
    </div>
  );
};

/**
 * RecordingPill (GLOSSARY: "pille"): a capsule under the menu bar, top centre. It shows only when
 * it has something to say (viewOf). A clip shows its own time, Annotate and Finish. The
 * window lets clicks through everywhere but the capsule; right-click opens the menu, the same as
 * the menu bar item's.
 */
export const RecordingPill = () => {
  const opened = useAtomValue(sessionAtom);
  const clipNow = useAtomValue(clipAtom);
  const annotating = useAtomValue(annotateAtom);
  const session = AsyncResult.isSuccess(opened) ? opened.value : null;
  const clipStart = AsyncResult.isSuccess(clipNow) ? clipNow.value : null;
  const active = session !== null && sessionState(session) === "active";
  const now = useNow(active);

  const openMenu = useAtomSet(openMenuAtom);
  const setSlot = useAtomSet(setScreenshotSlotAtom);
  const setSize = useAtomSet(setPillSizeAtom);
  const toggleClip = useAtomSet(toggleClipAtom);
  const setAnnotate = useAtomSet(setAnnotateAtom);

  useClickThrough("pill");
  useEffect(() => {
    setSlot({ payload: { slot: capsuleSlot(windowRect()) } });
  }, [setSlot]);

  const shell = useRef<HTMLDivElement>(null);
  const landing = useLanding();
  // The capsule glows once as it takes a screenshot in.
  useEffect(() => {
    if (landing.landed === null || reducedMotion()) return;
    shell.current?.animate(
      [
        { boxShadow: "0 0 0 0 rgb(255 255 255 / 0)" },
        { boxShadow: "0 0 18px 4px rgb(255 255 255 / 0.55)", offset: 0.2 },
        { boxShadow: "0 0 0 0 rgb(255 255 255 / 0)" },
      ],
      { duration: 700, delay: HOLD, easing: "ease-out" },
    );
  }, [landing.landed]);

  const view = viewOf(session, clipStart !== null, landing.busy);
  const time = session === null ? "" : clock(elapsed(session, now));
  const clipTime = clipStart === null ? "0:00" : clock(DateTime.distance(clipStart, now));
  const [width, setWidth] = useState<number>(capsule.height);

  const hidden = view === "hidden";
  const size = pillSize(hidden ? null : width, landing.busy);
  const [fitWidth, fitHeight] = size === null ? [null, null] : [size.width, size.height];
  useEffect(() => {
    setSize({
      payload: {
        size:
          fitWidth === null || fitHeight === null ? null : { width: fitWidth, height: fitHeight },
      },
    });
  }, [fitWidth, fitHeight, setSize]);
  return (
    <div
      className="pointer-events-none relative h-screen w-screen select-none"
      onContextMenu={(event) => {
        event.preventDefault();
        openMenu({ payload: undefined });
      }}
    >
      {landing.image !== null && (
        <img
          alt=""
          src={landing.image.url}
          draggable={false}
          className={cn(
            "absolute rounded-lg shadow-[0_8px_24px_rgb(0_0_0/0.35)]",
            "transition-[translate,scale,opacity] ease-[cubic-bezier(0.32,0.72,0,1)]",
            landing.image.dropping && "opacity-0",
          )}
          style={{
            // Centred: the window may shrink round it (pillSize), but its centre stays put.
            left: `calc(50% - ${landing.image.rect.width / 2}px)`,
            top: landing.image.rect.y,
            width: landing.image.rect.width,
            height: landing.image.rect.height,
            transitionDuration: `${DROP}ms`,
            transformOrigin: "top center",
            ...(landing.image.dropping
              ? {
                  translate: `0 ${capsule.top + capsule.height / 2 - landing.image.rect.y}px`,
                  scale: "0.08",
                }
              : {}),
          }}
        />
      )}
      <PillView
        ref={shell}
        view={view}
        time={time}
        clipTime={clipTime}
        annotate={AsyncResult.isSuccess(annotating) && annotating.value}
        onAnnotate={(on) => setAnnotate({ payload: { on } })}
        onFinish={() => toggleClip({ payload: undefined })}
        onWidth={setWidth}
        className="absolute left-1/2 -translate-x-1/2"
        style={{ top: capsule.top }}
      />
    </div>
  );
};
