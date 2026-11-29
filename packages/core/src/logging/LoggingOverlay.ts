import {
  adapterFor,
  closedLoggingOverlay,
  emptyFocus,
  placeWithoutWindow,
  type AppAdapter,
  type FocusSnapshot,
  type LoggingOverlayState,
  type LoggingPanel,
  type Rect,
  type WritingTarget,
} from "@kladd/domain";
import { Context, Effect, FiberHandle, Layer, Semaphore, Stream, SubscriptionRef } from "effect";
import { AppAdapters } from "../ports/AppAdapters";
import { FocusTracker } from "../ports/FocusTracker";
import { OverlayWindows } from "../ports/OverlayWindows";

const sameTarget = (a: WritingTarget, b: WritingTarget) =>
  a.app === b.app && a.document === b.document;

const sameRect = (a: Rect, b: Rect) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/**
 * Use case: show the logging overlay beside the window the user writes in, and tell its UI what
 * they write in. While it is open, it follows that app, so the writing target changes with the page,
 * and the overlay moves with its window. The pill's Summary opens and closes it; its settings button
 * swaps the summary for the log's settings. How placement works: docs/internals/overlay-placement.md.
 */
export class LoggingOverlay extends Context.Service<
  LoggingOverlay,
  {
    /** Shows the overlay on its summary, beside the app the user writes in. Never fails. */
    readonly open: Effect.Effect<void>;
    /** Hides the overlay and stops following the app it was opened for. */
    readonly close: Effect.Effect<void>;
    /**
     * The pill's Summary: opens the overlay on its summary, switches it back to the summary from the
     * settings, or closes it.
     */
    readonly toggle: Effect.Effect<void>;
    /** The pill's settings button: swaps the open overlay between summary and settings, or opens it on settings. */
    readonly toggleSettings: Effect.Effect<void>;
    /** The overlay now, then every change. */
    readonly changes: Stream.Stream<LoggingOverlayState>;
  }
>()("kladd/core/LoggingOverlay") {
  static readonly layer = Layer.effect(
    LoggingOverlay,
    Effect.gen(function* () {
      const focus = yield* FocusTracker;
      const windows = yield* OverlayWindows;
      const adapters = yield* AppAdapters;
      const state = yield* SubscriptionRef.make(closedLoggingOverlay);
      // The one watch of the app the overlay was opened for. Lives as long as the layer.
      const following = yield* FiberHandle.make<void, never>();
      // One change at a time, so a slow earlier open can't move the overlay after a newer one.
      const oneAtATime = Semaphore.withPermit(yield* Semaphore.make(1));

      /** Beside the snapshot's window, by the adapter's rule; at the screen's edge without one. */
      const place = Effect.fn("LoggingOverlay.place")(function* (
        adapter: AppAdapter,
        snapshot: FocusSnapshot,
      ) {
        const size = windows.size("logging");
        if (snapshot.window === null)
          return placeWithoutWindow(size, yield* windows.workArea(null));
        return adapter.place(snapshot.window, size, yield* windows.workArea(snapshot.window));
      });

      // Updates the writing target and moves the overlay with the app's window.
      const follow = Effect.fn("LoggingOverlay.follow")(function* (
        adapter: AppAdapter,
        opened: FocusSnapshot,
        at: Rect,
      ) {
        let bounds = at;
        yield* focus.watch.pipe(
          Stream.filter((snapshot) => snapshot.app?.bundleId === opened.app?.bundleId),
          Stream.runForEach((snapshot) =>
            Effect.gen(function* () {
              const target = adapter.target(snapshot);
              // Every set reaches the UI, so set only a target that changed.
              yield* SubscriptionRef.update(state, (current) =>
                sameTarget(current.target, target) ? current : { ...current, target },
              );
              // A snapshot without a window leaves the overlay where it is.
              if (snapshot.window === null) return;
              const next = yield* place(adapter, snapshot);
              if (sameRect(next, bounds)) return;
              bounds = next;
              yield* windows.moveTo("logging", next);
            }),
          ),
          Effect.catchTag("FocusTrackingFailed", (error) =>
            Effect.logWarning("Stopped following focus", error.reason),
          ),
        );
      });

      const show = Effect.fn("LoggingOverlay.show")(function* (panel: LoggingPanel) {
        // Before setting the target: a watch of the previous app must not overwrite this one's.
        yield* FiberHandle.clear(following);
        const snapshot = yield* focus.current.pipe(
          Effect.catchTag("FocusTrackingFailed", (error) =>
            Effect.logWarning("Could not read focus", error.reason).pipe(Effect.as(emptyFocus)),
          ),
        );
        const adapter = adapterFor(adapters.all, adapters.fallback, snapshot);
        const bounds = yield* place(adapter, snapshot);
        yield* Effect.annotateCurrentSpan({
          adapter: adapter.id,
          beside: snapshot.window !== null,
        });
        // Closed while it is shown, then open: the UI shows the new target first, then fades in.
        yield* SubscriptionRef.set(state, { open: false, panel, target: adapter.target(snapshot) });
        yield* windows.show("logging", bounds);
        yield* SubscriptionRef.update(state, (current) => ({ ...current, open: true }));
        if (snapshot.app !== null) {
          yield* FiberHandle.run(following, follow(adapter, snapshot, bounds));
        }
      });

      const hide = FiberHandle.clear(following).pipe(
        Effect.andThen(SubscriptionRef.update(state, (current) => ({ ...current, open: false }))),
        Effect.andThen(windows.hide("logging")),
      );

      const setPanel = (panel: LoggingPanel) =>
        SubscriptionRef.update(state, (current) => ({ ...current, panel }));

      const toggle = Effect.gen(function* () {
        const { open, panel } = yield* SubscriptionRef.get(state);
        if (!open) return yield* show("summary");
        yield* panel === "settings" ? setPanel("summary") : hide;
      });

      const toggleSettings = Effect.gen(function* () {
        const { open, panel } = yield* SubscriptionRef.get(state);
        if (!open) return yield* show("settings");
        yield* setPanel(panel === "settings" ? "summary" : "settings");
      });

      return LoggingOverlay.of({
        open: show("summary").pipe(oneAtATime),
        close: hide.pipe(oneAtATime, Effect.withSpan("LoggingOverlay.close")),
        toggle: toggle.pipe(oneAtATime, Effect.withSpan("LoggingOverlay.toggle")),
        toggleSettings: toggleSettings.pipe(
          oneAtATime,
          Effect.withSpan("LoggingOverlay.toggleSettings"),
        ),
        changes: SubscriptionRef.changes(state),
      });
    }),
  );
}
