import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import { app } from "electron";
import { Effect, Layer } from "effect";
import { MainLive } from "./MainLive";

/**
 * Quitting (the menu's Quit) waits for the layers' finalizers: capture stops cleanly, and what
 * Kladd set in the OS, such as its Hyprland shortcut binds, is removed. Then Electron exits.
 */
const quitRequested = Effect.callback<void>((resume) => {
  app.once("will-quit", (event) => {
    event.preventDefault();
    resume(Effect.void);
  });
});

NodeRuntime.runMain(
  Layer.launch(MainLive).pipe(
    Effect.raceFirst(quitRequested),
    Effect.ensuring(Effect.sync(() => app.exit(0))),
  ),
);
