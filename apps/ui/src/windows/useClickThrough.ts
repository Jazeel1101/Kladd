import { useAtomSet } from "@effect/atom-react";
import type { ClickThroughWindow } from "@kladd/domain";
import { useEffect } from "react";
import { setClickThroughAtom } from "./atoms";

/**
 * Lets clicks through the window everywhere but what it draws, marked `data-hit`. The window
 * starts letting clicks through (apps/desktop windows.ts) and still sees the pointer move.
 */
export const useClickThrough = (kind: typeof ClickThroughWindow.Type) => {
  const setClickThrough = useAtomSet(setClickThroughAtom);
  useEffect(() => {
    let through = true;
    const update = (next: boolean) => {
      if (next === through) return;
      through = next;
      setClickThrough({ payload: { kind, clickThrough: next } });
    };
    const onMove = (event: MouseEvent) =>
      update(!(event.target instanceof Element && event.target.closest("[data-hit]")));
    const onLeave = () => update(true);
    document.addEventListener("mousemove", onMove);
    document.documentElement.addEventListener("mouseleave", onLeave);
    return () => {
      document.removeEventListener("mousemove", onMove);
      document.documentElement.removeEventListener("mouseleave", onLeave);
    };
  }, [kind, setClickThrough]);
};
