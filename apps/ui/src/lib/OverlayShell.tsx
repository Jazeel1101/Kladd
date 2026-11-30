import type { ReactNode } from "react";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "../components/keyframery/scroll-area";
import { cn } from "./cn";

/** The panel's corner radius, the tab's, and the inverted radius where they meet. */
const R = 18;

export type Side = "left" | "right";

/**
 * The overlays' shell (the logging overlay, past sessions): a 300×400 panel whose content scrolls,
 * and, given a `tab`, controls on a tab that grows out of its bottom edge under the `side` corner,
 * an inverted radius where they meet. Panel and tab are `data-hit`, so clicks pass through the rest.
 */
export const OverlayShell = ({
  children,
  tab,
  side = "left",
}: {
  readonly children: ReactNode;
  readonly tab?: ReactNode;
  readonly side?: Side;
}) => {
  const right = side === "right";
  return (
    <div
      className={cn(
        "flex w-[300px] flex-col text-[12.5px] text-muted-foreground antialiased select-none",
        right ? "items-end" : "items-start",
      )}
    >
      <section
        data-hit
        className="flex h-[400px] w-full flex-col overflow-hidden bg-card"
        style={{
          borderRadius:
            tab === undefined ? R : right ? `${R}px ${R}px 0 ${R}px` : `${R}px ${R}px ${R}px 0`,
        }}
      >
        <ScrollArea className="min-h-0 flex-1">
          <ScrollAreaViewport>
            <ScrollAreaContent className="p-4">{children}</ScrollAreaContent>
          </ScrollAreaViewport>
          <ScrollAreaScrollbar>
            <ScrollAreaThumb />
          </ScrollAreaScrollbar>
        </ScrollArea>
      </section>
      {tab !== undefined && (
        // The tab and its fillet reach 1px up into the panel, so no hairline shows at the seam.
        <div
          data-hit
          className="relative -mt-px bg-card p-2 pt-[9px]"
          style={{ borderRadius: `0 0 ${R}px ${R}px` }}
        >
          <svg
            aria-hidden
            viewBox={`0 -1 ${R} ${R + 1}`}
            className={cn(
              "absolute -top-px fill-card",
              right ? "right-full -scale-x-100" : "left-full",
            )}
            style={{ width: R, height: R + 1 }}
          >
            <path d={`M0 -1H${R}V0A${R} ${R} 0 0 0 0 ${R}Z`} />
          </svg>
          {/* The library's radius variables, concentric with the tab: 18px outside, 8px in. */}
          <div className="flex items-center gap-2 [--button-radius:10px] [--toggle-radius:10px]">
            {tab}
          </div>
        </div>
      )}
    </div>
  );
};
