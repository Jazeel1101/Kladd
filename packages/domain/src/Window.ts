import { Schema } from "effect";

/**
 * Every window Kladd has. Kladd is overlays and a menu bar item: Settings is the one normal window,
 * and there is no main window.
 * - pill: RecordingPill, the capsule under the menu bar, top centre. Always loaded; it draws
 *   nothing without a session.
 * - logging: LoggingOverlay, grown down out of the pill; opens when a session ends.
 * - expanded: ExpandedView, the past sessions, opened from the menu.
 * - settings: the only normal window, opened from the menu.
 * - flight: ScreenshotFlight, a click-through overlay over the whole display that flies a new
 *   screenshot into the pill.
 * - ink: InkCanvas, a click-through overlay over the main display that draws a clip's strokes
 *   where Kladd draws them itself (Linux).
 */
export const WindowKind = Schema.Literals([
  "pill",
  "logging",
  "expanded",
  "settings",
  "flight",
  "ink",
]);
export type WindowKind = typeof WindowKind.Type;

/**
 * Windows the UI may close itself (contract HideWindow). Not `pill`: it always stays. Not `logging`:
 * core's LoggingOverlay closes it (contract ToggleLoggingOverlay), because it follows focus while open.
 */
export const ClosableWindow = Schema.Literals(["expanded"]);

/**
 * Windows larger than what they draw, which let clicks through their empty space (contract
 * SetClickThrough): the UI turns that off while the pointer is over what it draws.
 */
export const ClickThroughWindow = Schema.Literals(["pill", "logging"]);
