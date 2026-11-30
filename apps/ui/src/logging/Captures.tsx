import type { Screenshot } from "@kladd/domain";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { AspectRatio, AspectRatioImage } from "../components/keyframery/aspect-ratio";
import { Button } from "../components/keyframery/button";
import { cn } from "../lib/cn";

/**
 * Where the overlay's screenshots come from and what a click does: the app's are files main copies
 * to the clipboard; the design canvas's are samples (`pinned` holds one in a state to show it).
 */
export interface Captures {
  readonly src: (shot: Screenshot) => string;
  readonly copy: (shot: Screenshot) => void;
  readonly pinned?: { readonly id: Screenshot["id"]; readonly state: "hover" | "copied" };
}

export const CapturesContext = createContext<Captures>({ src: () => "", copy: () => {} });

const icon = {
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

const CopyIcon = () => (
  <svg {...icon}>
    <rect x="5.5" y="5.5" width="8" height="8" rx="1.75" />
    <path d="M10.5 3.5v-.25a.75.75 0 0 0-.75-.75H3.25a.75.75 0 0 0-.75.75v6.5c0 .41.34.75.75.75h.25" />
  </svg>
);

const Check = () => (
  <svg {...icon} strokeWidth={2}>
    <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
  </svg>
);

/** How long the tick stays after a copy. */
const COPIED = 1400;

/**
 * A screenshot that copies itself: hover darkens and blurs it under a copy icon, a click puts it on
 * the clipboard (main does, as the overlay never has focus), and a green tick confirms.
 */
export const CopyImage = ({
  shot,
  number,
  className,
}: {
  readonly shot: Screenshot;
  /** Its number in the session, as the summary points to it: "(skjermbilde 2)". */
  readonly number: number;
  readonly className?: string;
}) => {
  const { src, copy, pinned } = useContext(CapturesContext);
  const pin = pinned?.id === shot.id ? pinned.state : undefined;
  const [copied, setCopied] = useState(pin === "copied");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const onClick = () => {
    copy(shot);
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED);
  };
  const shown = copied || pin === "hover";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={copied ? "Kopiert" : `Kopier skjermbilde ${number}`}
      className={cn(
        "group/copy relative block cursor-copy rounded-[8px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <AspectRatio
        ratio={shot.display.width / shot.display.height}
        className="[--aspect-ratio-radius:8px]"
      >
        <AspectRatioImage
          src={src(shot)}
          alt={`Skjermbilde ${number}`}
          className={cn(
            "transition-[filter] duration-[calc(200ms*var(--kf-speed,1))] ease-house motion-reduce:transition-none",
            "group-hover/copy:blur-[2px] group-hover/copy:[--aspect-ratio-brightness:0.45]",
            shown && "blur-[2px] [--aspect-ratio-brightness:0.45]",
          )}
        />
        <span
          className={cn(
            "pointer-events-none absolute inset-0 flex items-center justify-center text-white [&_svg]:size-4",
            "scale-90 opacity-0 transition-[opacity,scale] duration-[calc(200ms*var(--kf-speed,1))] ease-pop motion-reduce:transition-none",
            "group-hover/copy:scale-100 group-hover/copy:opacity-100",
            shown && "scale-100 opacity-100",
          )}
        >
          {copied ? (
            <span className="text-green-400">
              <Check />
            </span>
          ) : (
            <CopyIcon />
          )}
        </span>
      </AspectRatio>
    </button>
  );
};

/** The session's screenshots, numbered as the summary numbers them, three to a row. */
export const Images = ({ shots }: { readonly shots: ReadonlyArray<Screenshot> }) => (
  <div className="grid grid-cols-3 gap-1">
    {shots.map((shot, i) => (
      <CopyImage key={shot.id} shot={shot} number={i + 1} />
    ))}
  </div>
);

/** The first screenshots, fanned back to the left so the front one sits against the count. */
const Stack = ({ shots }: { readonly shots: ReadonlyArray<Screenshot> }) => {
  const { src } = useContext(CapturesContext);
  return (
    <span className="relative block h-4 w-6" aria-hidden>
      {shots.slice(0, 3).map((shot, i) => (
        <img
          key={shot.id}
          src={src(shot)}
          alt=""
          className="absolute h-3.5 w-5 rounded-[3px] object-cover shadow-[0_0_0_1px_rgb(0_0_0/0.5)]"
          style={{ left: (2 - i) * 2, top: 2 - i, zIndex: 3 - i }}
        />
      ))}
    </span>
  );
};

/** The tab's image button, a toggle: on, the screenshots replace the summary. */
export const ImagesButton = ({
  shots,
  on,
  onChange,
}: {
  readonly shots: ReadonlyArray<Screenshot>;
  readonly on: boolean;
  readonly onChange: (on: boolean) => void;
}) => (
  <Button
    variant={on ? "default" : "ghost"}
    size="sm"
    className="gap-1 ps-2"
    aria-pressed={on}
    aria-label={`${shots.length} skjermbilder`}
    onClick={() => onChange(!on)}
  >
    <Stack shots={shots} />
    {shots.length}
  </Button>
);
