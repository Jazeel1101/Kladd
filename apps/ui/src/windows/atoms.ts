import { KladdClient } from "../rpc";

/**
 * Lets clicks through a window's empty space (domain ClickThroughWindow). Use with
 * `{ payload: { kind, clickThrough } }`.
 */
export const setClickThroughAtom = KladdClient.mutation("SetClickThrough");
