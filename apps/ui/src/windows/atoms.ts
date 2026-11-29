import { KladdClient } from "../rpc";

/** Close a window the UI may close (domain ClosableWindow). Use with `{ payload: { kind } }`. */
export const hideWindowAtom = KladdClient.mutation("HideWindow");
/**
 * Lets clicks through a window's empty space (domain ClickThroughWindow). Use with
 * `{ payload: { kind, clickThrough } }`.
 */
export const setClickThroughAtom = KladdClient.mutation("SetClickThrough");
