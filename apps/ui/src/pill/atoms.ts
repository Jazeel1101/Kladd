import { KladdClient } from "../rpc";

/** Pops up Kladd's native menu at the pointer, the one the menu bar item opens, drawn by main. */
export const openMenuAtom = KladdClient.mutation("OpenPillMenu");
/** Tells main where the logging overlay grows out of the pill. Use with `{ payload: { dock } }`. */
export const setPillDockAtom = KladdClient.mutation("SetPillDock");
/** Tells main where ⌃⇧C screenshots land under the pill. Use with `{ payload: { slot } }`. */
export const setScreenshotSlotAtom = KladdClient.mutation("SetScreenshotSlot");
