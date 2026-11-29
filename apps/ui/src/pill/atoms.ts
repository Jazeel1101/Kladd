import { KladdClient } from "../rpc";

/** Pops up Kladd's native menu at the pointer, the one the menu bar item opens, drawn by main. */
export const openMenuAtom = KladdClient.mutation("OpenPillMenu");
/** Tells main what the pill draws now, or null for nothing. Use with `{ payload: { size } }`. */
export const setPillSizeAtom = KladdClient.mutation("SetPillSize");
/** Tells main where ⌃⇧C screenshots land under the pill. Use with `{ payload: { slot } }`. */
export const setScreenshotSlotAtom = KladdClient.mutation("SetScreenshotSlot");
