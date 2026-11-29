import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Button } from "@ui-sdk/react/button";
import { screenshotUrl } from "@kladd/contract";
import {
  clock,
  elapsed,
  sessionState,
  type Rect,
  type ScreenshotFlight,
  type Session,
} from "@kladd/domain";
import { DateTime, Duration } from "effect";
import { AsyncResult } from "effect/reactivity";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "../lib/cn";
import { liquidColor } from "../lib/liquid";
import {
  loggingOverlayAtom,
  toggleLoggingOverlayAtom,
  toggleLogSettingsAtom,
} from "../logging/atoms";
import { SparklesIcon } from "../logging/icons";
import { screenshotTrayAtom } from "../screenshot/atoms";
import {
  clipAtom,
  endSessionAtom,
  finishLoggingAtom,
  sessionAtom,
  takeScreenshotAtom,
  toggleClipAtom,
} from "../session/atoms";
import { useClickThrough } from "../windows/useClickThrough";
import { openMenuAtom, setPillSizeAtom, setScreenshotSlotAtom } from "./atoms";
import { capsule, capsuleSlot, pillSize } from "./capsule";

/** How long the controls show after a session starts, so the student sees what they can do. */
const reveal = Duration.seconds(3.5);
/** How long the controls stay after the pointer leaves, so passing over the edge doesn't flicker. */
const LINGER = 400;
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

const Chip = ({
  label,
  title,
  onClick,
  tone = "plain",
  children,
}: {
  readonly label: string;
  readonly title?: string;
  readonly onClick: () => void;
  readonly tone?: "plain" | "primary" | "on";
  readonly children: ReactNode;
}) => (
  <Button
    aria-label={label}
    title={title ?? label}
    onClick={onClick}
    className={cn(
      "flex h-7 shrink-0 items-center gap-1.5 rounded-full border-0 px-3 text-[12.5px] font-medium whitespace-nowrap",
      "transition-[background-color,color,scale] duration-150 ease-out active:scale-95",
      "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white/40",
      tone === "primary"
        ? "bg-blue-500 text-white hover:bg-blue-400"
        : tone === "on"
          ? "bg-white/15 text-white hover:bg-white/20"
          : "bg-transparent text-zinc-300 hover:bg-white/10 hover:text-white",
    )}
  >
    {children}
  </Button>
);

const Divider = () => <span className="mx-1 h-4 w-px shrink-0 bg-white/15" aria-hidden />;

/** The red dot and running time that lead the capsule while a session records. */
const Lead = ({ time, live }: { readonly time: string; readonly live: boolean }) => (
  <span className="flex h-7 shrink-0 items-center gap-2 pr-2 pl-2.5 text-[12.5px] font-semibold text-zinc-100 tabular-nums">
    <span
      className={cn(
        "size-2 rounded-full bg-red-500",
        live && "animate-pulse shadow-[0_0_8px_2px_rgb(239_68_68/0.7)]",
      )}
      aria-hidden
    />
    {time}
  </span>
);

const icon = {
  width: 14,
  height: 14,
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

/** A pen: hold ⇧ to draw during a clip. */
const PenIcon = () => (
  <svg {...icon}>
    <path d="M10.5 3.5l2 2L6 12l-2.75.75L4 10z" />
  </svg>
);

/** A cog: the log's settings. */
const GearIcon = () => (
  <svg {...icon}>
    <circle cx="8" cy="8" r="2" />
    <path d="M8 1.75v1.5M8 12.75v1.5M14.25 8h-1.5M3.25 8h-1.5M12.4 3.6l-1.06 1.06M4.66 11.34 3.6 12.4M12.4 12.4l-1.06-1.06M4.66 4.66 3.6 3.6" />
  </svg>
);

/**
 * What the capsule shows, from the session and its clip. A session can run for hours, and the menu
 * bar item shows it records, so the capsule stays off screen while it does: it shows only while a
 * clip records, for a moment after the session starts (its controls, kept while the pointer is on
 * them), while a screenshot drops in, and in logging mode.
 */
type View = "hidden" | "compact" | "controls" | "clip" | "logging";

const viewOf = (
  session: Session | null,
  clipping: boolean,
  now: DateTime.Utc,
  pointed: boolean,
  landing: boolean,
): View => {
  const state = session === null ? null : sessionState(session);
  if (session === null || state === "logged") return "hidden";
  if (state === "ended") return "logging";
  if (clipping) return "clip";
  const fresh = Duration.isLessThan(DateTime.distance(session.startedAt, now), reveal);
  if (pointed || fresh) return "controls";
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
 * RecordingPill (GLOSSARY: "pille"): a capsule under the menu bar, top centre, in the spirit of
 * Scrawl's. It shows only when it has something to say (viewOf): the menu bar item is what shows a
 * session records. A clip shows its own time, the ⇧ ink hint and Finish. Ended, it holds the log's
 * buttons, and the logging overlay opens beside the app the student writes in. The window lets clicks through everywhere but the capsule; right-click opens the menu, the
 * same as the menu bar item's.
 */
export const RecordingPill = () => {
  const opened = useAtomValue(sessionAtom);
  const clipNow = useAtomValue(clipAtom);
  const overlayNow = useAtomValue(loggingOverlayAtom);
  const session = AsyncResult.isSuccess(opened) ? opened.value : null;
  const clipStart = AsyncResult.isSuccess(clipNow) ? clipNow.value : null;
  const overlay = AsyncResult.isSuccess(overlayNow) ? overlayNow.value : null;
  const active = session !== null && sessionState(session) === "active";
  const now = useNow(active);

  const openMenu = useAtomSet(openMenuAtom);
  const setSlot = useAtomSet(setScreenshotSlotAtom);
  const setSize = useAtomSet(setPillSizeAtom);
  const end = useAtomSet(endSessionAtom);
  const finishLogging = useAtomSet(finishLoggingAtom);
  const screenshot = useAtomSet(takeScreenshotAtom);
  const toggleClip = useAtomSet(toggleClipAtom);
  const toggleOverlay = useAtomSet(toggleLoggingOverlayAtom);
  const toggleSettings = useAtomSet(toggleLogSettingsAtom);
  const run = (action: (options: { payload: undefined }) => void) => () =>
    action({ payload: undefined });

  useClickThrough("pill");
  useEffect(() => {
    setSlot({ payload: { slot: capsuleSlot(windowRect()) } });
  }, [setSlot]);

  const [hovered, setHovered] = useState(false);
  const linger = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hover = (on: boolean) => {
    clearTimeout(linger.current);
    if (on) setHovered(true);
    else linger.current = setTimeout(() => setHovered(false), LINGER);
  };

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

  const view = viewOf(session, clipStart !== null, now, hovered, landing.busy);
  const time = session === null ? "" : clock(elapsed(session, now));

  // The capsule springs to the width of what it holds.
  const content = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number>(capsule.height);
  useLayoutEffect(() => {
    const element = content.current;
    if (element === null) return;
    const measure = () =>
      setWidth(Math.max(capsule.height - 2, element.offsetWidth + 2 * inset + 2));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [view]);

  const showing = (panel: "summary" | "settings") =>
    overlay?.open === true && overlay.panel === panel;
  const body: Record<View, ReactNode> = {
    hidden: null,
    compact: <Lead time={time} live={false} />,
    controls: (
      <>
        <Lead time={time} live={false} />
        <Divider />
        <Chip label="Screenshot" title="Take screenshot (⌃⇧C)" onClick={run(screenshot)}>
          Screenshot
        </Chip>
        <Chip label="Clip" title="Record a clip with your voice (⌥⇧C)" onClick={run(toggleClip)}>
          Clip
        </Chip>
        <Chip label="End session" onClick={run(end)}>
          End
        </Chip>
      </>
    ),
    clip: (
      <>
        <Lead time={clipStart === null ? "0:00" : clock(DateTime.distance(clipStart, now))} live />
        <Divider />
        <span className="flex h-7 shrink-0 items-center gap-1.5 px-2 text-[12.5px] text-zinc-400">
          <PenIcon />
          Hold ⇧ to draw
        </span>
        <Chip
          label="Finish clip"
          title="Finish the clip (⌥⇧C)"
          tone="primary"
          onClick={run(toggleClip)}
        >
          Finish
        </Chip>
      </>
    ),
    logging: (
      <>
        <span className="flex h-7 shrink-0 items-center gap-2 pr-1 pl-2.5 text-[12.5px] font-semibold text-zinc-100 tabular-nums">
          <span className="size-2 rounded-full bg-zinc-500" aria-hidden />
          {time}
        </span>
        <Divider />
        <Chip
          label={showing("summary") ? "Hide summary" : "Show summary"}
          tone={showing("summary") ? "on" : "plain"}
          onClick={run(toggleOverlay)}
        >
          <SparklesIcon size={14} />
          {/* In an element: ui-sdk sizes a button whose only element is an svg as icon-only. */}
          <span>Summary</span>
        </Chip>
        <Chip
          label="Log settings"
          tone={showing("settings") ? "on" : "plain"}
          onClick={run(toggleSettings)}
        >
          <GearIcon />
        </Chip>
        <Divider />
        <Chip label="Done logging" tone="primary" onClick={run(finishLogging)}>
          Done
        </Chip>
      </>
    ),
  };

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
      <div
        ref={shell}
        data-hit={hidden ? undefined : true}
        aria-hidden={hidden}
        onPointerEnter={() => hover(true)}
        onPointerLeave={() => hover(false)}
        className={cn(
          "absolute left-1/2 flex -translate-x-1/2 items-center overflow-hidden border border-white/10",
          "transition-[width,opacity,scale,filter] duration-[420ms] ease-[cubic-bezier(0.34,1.4,0.64,1)]",
          "shadow-[0_6px_18px_rgb(0_0_0/0.35)]",
          hidden ? "pointer-events-none scale-[0.94] opacity-0 blur-[4px]" : "pointer-events-auto",
        )}
        style={{
          top: capsule.top,
          height: capsule.height,
          width,
          borderRadius: capsule.radius,
          background: liquidColor,
          padding: inset,
        }}
      >
        <div
          ref={content}
          key={view}
          className={cn(
            "flex h-full w-max shrink-0 items-center gap-0.5 transition-opacity duration-200 starting:opacity-0",
          )}
        >
          {body[view]}
        </div>
      </div>
    </div>
  );
};
