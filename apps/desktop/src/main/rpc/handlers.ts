import { KladdRpcs } from "@kladd/contract";
import {
  Clips,
  InkCanvas,
  LoggingOverlay,
  OverlayWindows,
  Screenshots,
  Sessions,
} from "@kladd/core";
import { Effect, Option, Stream } from "effect";
import { PillActions } from "../pillActions";
import { PillMenu } from "../pillMenu";

/**
 * Maps each Rpc in @kladd/contract to a core use case, or to a PillActions action, which shows its
 * error. Keep handlers thin: no logic here, only translation between the wire shape and core.
 */
export const RpcHandlersLive = KladdRpcs.toLayer(
  Effect.gen(function* () {
    const sessions = yield* Sessions;
    const clips = yield* Clips;
    const logging = yield* LoggingOverlay;
    const windows = yield* OverlayWindows;
    const screenshots = yield* Screenshots;
    const ink = yield* InkCanvas;
    const actions = yield* PillActions;
    const pillMenu = yield* PillMenu;
    return {
      WatchSession: () => Stream.map(sessions.changes, Option.getOrNull),
      WatchPastSessions: () => sessions.past,
      WatchSummary: () => sessions.summary,
      WatchClip: () => Stream.map(clips.changes, Option.getOrNull),
      FinishLogging: () => actions.finishLogging,
      ToggleClip: () => actions.clip,
      WatchAnnotate: () => clips.annotating,
      SetAnnotate: ({ on }) => clips.annotate(on),
      ToggleLoggingOverlay: () => logging.toggle,
      RetrySummary: () => sessions.retrySummary,
      CopyScreenshot: ({ session, id }) => actions.copyScreenshot(session, id),
      WatchLoggingOverlay: () => logging.changes,
      WatchScreenshots: () => screenshots.changes,
      LandScreenshot: ({ id }) => screenshots.land(id),
      SetScreenshotSlot: ({ slot }) => screenshots.aimAt(slot),
      WatchInk: () => ink.frames,
      OpenPillMenu: () => pillMenu.open,
      SetClickThrough: ({ kind, clickThrough }) => windows.setClickThrough(kind, clickThrough),
      SetPillSize: ({ size }) => windows.fit("pill", size),
    };
  }),
);
