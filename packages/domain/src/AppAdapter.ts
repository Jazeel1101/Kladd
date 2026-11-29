import type { FocusSnapshot } from "./Focus";
import { placeBesideWindow, type Rect, type Size } from "./Placement";
import type { WritingTarget } from "./WritingTarget";

/**
 * Per-app rules for what the logging overlay says the user is writing in, and where it goes beside
 * that app's window (GLOSSARY: "app-adapter"). Adapters are pure: they read a FocusSnapshot and
 * never call the OS. Adding one: docs/operations/adding-app-support.md.
 */
export interface AppAdapter {
  readonly id: string;
  /** macOS bundle ids this adapter handles. Empty for the fallback adapter. */
  readonly bundleIds: ReadonlyArray<string>;
  /** What the user is writing in (GLOSSARY: WritingTarget). */
  readonly target: (focus: FocusSnapshot) => WritingTarget;
  /** Where a panel of `size` goes beside the app's focused `window`, inside `screen` (its display's work area). */
  readonly place: (window: Rect, size: Size, screen: Rect) => Rect;
}

/** The app's name and its focused window's title: what an adapter reports unless it knows better. */
export const defaultTarget = (focus: FocusSnapshot): WritingTarget => ({
  app: focus.app?.name ?? null,
  document: focus.title,
});

/**
 * Declares an adapter, so every adapter file reads the same way. `target` defaults to
 * defaultTarget, `place` to placeBesideWindow.
 */
export const makeAppAdapter = (
  adapter: Omit<AppAdapter, "target" | "place"> & Partial<Pick<AppAdapter, "target" | "place">>,
): AppAdapter => ({
  target: defaultTarget,
  place: (window, size, screen) => placeBesideWindow(window, size, screen),
  ...adapter,
});

/** The adapter for the front app, or `fallback` when none matches. */
export const adapterFor = (
  adapters: ReadonlyArray<AppAdapter>,
  fallback: AppAdapter,
  focus: FocusSnapshot,
): AppAdapter => {
  const bundleId = focus.app?.bundleId;
  if (bundleId === undefined) return fallback;
  return adapters.find((adapter) => adapter.bundleIds.includes(bundleId)) ?? fallback;
};
