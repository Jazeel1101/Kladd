import { Schema } from "effect";
import { WritingTarget } from "./WritingTarget";

/** The logging overlay as the pill and the overlay's own UI see it. */
export const LoggingOverlayState = Schema.Struct({
  open: Schema.Boolean,
  /** Where the user writes, as the app adapter reports it; followed while the overlay is open. */
  target: WritingTarget,
});
export type LoggingOverlayState = typeof LoggingOverlayState.Type;

export const closedLoggingOverlay: LoggingOverlayState = {
  open: false,
  target: { app: null, document: null },
};
