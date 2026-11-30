import { useAtomValue } from "@effect/atom-react";
import { type InkFrame, type InkPoint, inkColor, inkFade, inkHold, inkWidth } from "@kladd/domain";
import { AsyncResult } from "effect/reactivity";
import { inkAtom } from "./atoms";

/** A smooth path through `points`: through their midpoints, each point the control, so no corners. */
const pathOf = (points: ReadonlyArray<InkPoint>): string => {
  const [first, ...rest] = points;
  if (first === undefined) return "";
  let d = `M${first[0]} ${first[1]}`;
  let a = first;
  for (const b of rest) {
    d += ` Q${a[0]} ${a[1]} ${(a[0] + b[0]) / 2} ${(a[1] + b[1]) / 2}`;
    a = b;
  }
  return `${d} L${a[0]} ${a[1]}`;
};

/** Holds a let-go stroke, then fades it as (1 - p)² (ease-out quad), as macOS's helper does. */
const fade = (path: SVGPathElement | null) => {
  path?.animate(
    [
      { opacity: 1 },
      {
        opacity: 1,
        offset: inkHold / (inkHold + inkFade),
        easing: "cubic-bezier(0.5, 1, 0.89, 1)",
      },
      { opacity: 0 },
    ],
    { duration: (inkHold + inkFade) * 1000, fill: "forwards" },
  );
};

/** The strokes as they look: the live one, and the let-go ones as they fade. */
export const InkView = ({ frame }: { readonly frame: InkFrame | null }) => {
  const stroke = {
    fill: "none",
    stroke: inkColor,
    strokeWidth: inkWidth,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  } as const;
  return (
    <svg className="pointer-events-none absolute inset-0 size-full">
      {frame?.fading.map(({ id, points }) => (
        <path key={id} ref={fade} d={pathOf(points)} {...stroke} />
      ))}
      {frame?.live != null && <path d={pathOf(frame.live)} {...stroke} />}
    </svg>
  );
};

/**
 * InkCanvas: the strokes of a clip over the whole main display, which its video records. The
 * window never takes the pointer or focus (windows.ts), and main hides it while it is empty.
 */
export function InkCanvas() {
  return (
    <div className="fixed inset-0">
      <InkView frame={AsyncResult.getOrElse(useAtomValue(inkAtom), () => null)} />
    </div>
  );
}
