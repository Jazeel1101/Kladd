import { app } from "electron";
import { Effect, Layer } from "effect";
import { registerScreenshotScheme } from "./screenshotProtocol";

/** Waits for Electron to be ready and applies app-wide rules. Window layers depend on this. */
export const ElectronAppLive = Layer.effectDiscard(
  Effect.gen(function* () {
    // Kladd lives in the menu bar, so closing Settings must not quit.
    app.on("window-all-closed", () => {});
    app.on("web-contents-created", (_event, contents) => {
      // Windows only show our own UI: no navigation away, no popups.
      contents.on("will-navigate", (navigation) => navigation.preventDefault());
      contents.setWindowOpenHandler(() => ({ action: "deny" }));
    });
    // Custom schemes must be registered before the app is ready.
    registerScreenshotScheme();
    yield* Effect.promise(() => app.whenReady());
    // Kladd is overlays and a menu bar item: no Dock icon or app-switcher entry.
    app.dock?.hide();
  }),
);
