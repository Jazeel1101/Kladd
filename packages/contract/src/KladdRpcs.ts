import {
  ClickThroughWindow,
  ClosableWindow,
  InkFrame,
  LoggingOverlayState,
  PastSession,
  ScreenshotId,
  ScreenshotSlot,
  ScreenshotTray,
  Session,
  SummaryStatus,
} from "@kladd/domain";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

/**
 * Every call the UI can make to the main process.
 * Add an Rpc here, then implement it in apps/desktop/src/main/rpc/handlers.ts.
 * Payload, success and error must be schemas from @kladd/domain (or plain Schema), never classes from core.
 * The pill's and menu's actions fail in main, which shows the error, so they have no error here.
 */
export class KladdRpcs extends RpcGroup.make(
  /** The open session (active, or ended and waiting for its log; null without one), then every change. */
  Rpc.make("WatchSession", {
    success: Schema.NullOr(Session),
    stream: true,
  }),
  /** Every session that is not active, newest first, then again on every change. */
  Rpc.make("WatchPastSessions", {
    success: Schema.Array(PastSession),
    stream: true,
  }),
  /** When the clip recording now started (null without one), then every change. */
  Rpc.make("WatchClip", {
    success: Schema.NullOr(Schema.DateTimeUtc),
    stream: true,
  }),
  /**
   * The ended session's summary, which the logging overlay shows: being written, written or
   * failed (null without an ended session), then every change.
   */
  Rpc.make("WatchSummary", {
    success: Schema.NullOr(SummaryStatus),
    stream: true,
  }),
  /** Ends the active session; the pill turns to logging mode and the logging overlay opens. */
  Rpc.make("EndSession"),
  /** The logging-mode pill's Done: the log is written, and the pill hides. */
  Rpc.make("FinishLogging"),
  /** Like ⌃⇧C: a screenshot into the active session. */
  Rpc.make("TakeScreenshot"),
  /** Like ⌥⇧C: starts a clip in the active session, or stops the one recording. */
  Rpc.make("ToggleClip"),
  /** The logging-mode pill's Summary: opens the logging overlay on its summary, or closes it. */
  Rpc.make("ToggleLoggingOverlay"),
  /** The logging-mode pill's settings: swaps the overlay between the summary and the log's settings. */
  Rpc.make("ToggleLogSettings"),
  /** The logging overlay now, then every change. */
  Rpc.make("WatchLoggingOverlay", {
    success: LoggingOverlayState,
    stream: true,
  }),
  /** Pops up the native menu at the pointer: the one the menu bar item opens. */
  Rpc.make("OpenPillMenu"),
  /** The screenshot in flight and the attached ones, then every change. ⌃⇧C takes one. */
  Rpc.make("WatchScreenshots", {
    success: ScreenshotTray,
    stream: true,
  }),
  /** The strokes the ink window draws over the main display, then every change (Linux clips). */
  Rpc.make("WatchInk", { success: InkFrame, stream: true }),
  /** The flight window's screenshot has dropped into the pill. */
  Rpc.make("LandScreenshot", { payload: { id: ScreenshotId } }),
  /** Where a ⌃⇧C screenshot lands under the pill. The pill sends it once it is placed. */
  Rpc.make("SetScreenshotSlot", { payload: { slot: ScreenshotSlot } }),
  Rpc.make("HideWindow", { payload: { kind: ClosableWindow } }),
  /**
   * Whether clicks on a window pass through to the apps below. The window is larger than what it
   * draws (the capsule), so the UI turns this off only while the pointer is over it.
   */
  /**
   * What the pill draws now: its size at the top centre of its window, or null for nothing. On
   * Linux, where clicks can't pass through a window's empty space, the window shrinks to it.
   */
  Rpc.make("SetPillSize", {
    payload: {
      size: Schema.NullOr(Schema.Struct({ width: Schema.Finite, height: Schema.Finite })),
    },
  }),
  Rpc.make("SetClickThrough", {
    payload: { kind: ClickThroughWindow, clickThrough: Schema.Boolean },
  }),
) {}
