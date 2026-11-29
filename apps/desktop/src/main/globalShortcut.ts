import { type Sessions, whileSessionActive } from "@kladd/core";
import { hyprlandShortcut, hyprlandUnbind, onHyprland } from "@kladd/platform-linux";
import { dialog, globalShortcut } from "electron";
import { Effect, type Scope, Stream } from "effect";

/** The dialog for a failed shortcut action, by error tag. */
export const captureErrorMessage = (
  tag: "ScreenCapturePermissionDenied" | "ScreenCaptureFailed",
  failed: string,
): string => {
  switch (tag) {
    case "ScreenCapturePermissionDenied":
      return "Kladd needs screen recording permission (System Settings → Privacy & Security).";
    case "ScreenCaptureFailed":
      return `Kladd could not ${failed}. Try again, or restart Kladd.`;
  }
};

/**
 * Runs `action` whenever `accelerator` is pressed in any app while a session is active, and shows
 * its failure as `message(error)`. Between sessions Kladd holds no keys, so apps keep them (a
 * terminal's ⌃⇧C copies). Logs a warning, naming `what` goes off, when another app already has
 * the shortcut.
 */
export const registerShortcut = Effect.fn("registerShortcut")(function* <
  E extends { readonly _tag: string },
>(
  accelerator: string,
  action: Effect.Effect<unknown, E>,
  message: (error: E) => string,
  what: string,
): Effect.fn.Return<void, never, Sessions | Scope.Scope> {
  // Actions run in the layer's scope, so ending the session doesn't cut one short.
  const scope = yield* Effect.scope;
  const run = action.pipe(
    Effect.asVoid,
    Effect.catch((error) => Effect.sync(() => dialog.showErrorBox("Kladd", message(error)))),
    Effect.forkIn(scope),
  );
  // Electron's shortcuts are X11 grabs on Linux, which miss keys typed into Wayland apps.
  if (process.platform === "linux" && onHyprland()) {
    // A Kladd killed mid-session left its bind, which would keep the keys from apps.
    yield* Effect.ignore(hyprlandUnbind(accelerator));
    yield* whileSessionActive(
      hyprlandShortcut(accelerator).pipe(
        Stream.runForEach(() => run),
        Effect.catch((reason) =>
          Effect.logWarning(`Could not bind ${accelerator} in Hyprland; ${what} are off`, reason),
        ),
      ),
    );
    return;
  }
  const context = yield* Effect.context<never>();
  yield* whileSessionActive(
    Effect.gen(function* () {
      const registered = yield* Effect.acquireRelease(
        Effect.sync(() =>
          globalShortcut.register(accelerator, () => Effect.runForkWith(context)(run)),
        ),
        () => Effect.sync(() => globalShortcut.unregister(accelerator)),
      );
      if (!registered)
        yield* Effect.logWarning(`${accelerator} is taken by another app; ${what} are off`);
    }),
  );
});
