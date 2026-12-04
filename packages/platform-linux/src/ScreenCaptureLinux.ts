import { ScreenCapture } from "@kladd/core";
import { ScreenCaptureFailed } from "@kladd/domain";
import { Effect, FileSystem, Layer } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { decodeMonitors, displaysOf, request } from "./hyprland";
import { runToolOk, startRecorder } from "./tools";

const failed = (reason: string) => new ScreenCaptureFailed({ reason });

/** How long a screenshot may take: grim takes well under a second. */
export const screenshotTimeout = "10 seconds";

/**
 * The main monitor's output name, such as "DP-2" (hyprland.ts displaysOf), or null outside
 * Hyprland, where the tools capture every output or their own default.
 */
export const mainOutput = request("j/monitors").pipe(
  Effect.flatMap(decodeMonitors),
  Effect.map((monitors) => displaysOf(monitors)[0]?.name ?? null),
  Effect.orElseSucceed(() => null),
);

/**
 * gpu-screen-recorder's arguments for the main monitor into `file`, without sound: as on macOS,
 * fit into 1920×1200 at 30 fps, H.264 at 4 Mbit/s with a keyframe every 2 s so any `t` decodes fast.
 * Fragmented at every keyframe, so a file cut off by a crash still plays up to its last 2 s.
 */
export const videoArgs = (output: string | null, file: string): ReadonlyArray<string> => [
  "-w",
  output ?? "screen",
  "-f",
  "30",
  "-k",
  "h264",
  "-c",
  "mp4",
  "-s",
  "1920x1200",
  "-bm",
  "cbr",
  "-q",
  "4000",
  "-keyint",
  "2",
  "-cursor",
  "yes",
  // delay_moov: the first frame's timestamp isn't 0, which an empty moov can't say.
  "-ffmpeg-opts",
  "movflags=frag_keyframe+empty_moov+delay_moov",
  "-o",
  file,
];

/**
 * Starts a screen video of the main monitor at `file`, once gpu-screen-recorder has written its
 * first bytes. Shared by ScreenCapture.recordVideo and clips.
 */
export const startVideo = Effect.fn("ScreenCaptureLinux.startVideo")(function* (file: string) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fs = yield* FileSystem.FileSystem;
  const recorder = yield* startRecorder(
    spawner,
    "gpu-screen-recorder",
    videoArgs(yield* mainOutput, file),
    fs.exists(file).pipe(Effect.orElseSucceed(() => false)),
    "10 seconds",
  ).pipe(Effect.mapError(failed));
  return { stop: Effect.mapError(recorder.stop, failed) };
});

/**
 * Linux ScreenCapture, for wlroots-style compositors such as Hyprland: screenshots with `grim`,
 * video with `gpu-screen-recorder`. Wayland asks no permission for either, so permission is
 * always granted; a missing tool fails the capture instead. Captures can't leave out Kladd's own
 * windows. See docs/internals/linux.md.
 */
export const ScreenCaptureLinux = Layer.effect(
  ScreenCapture,
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const fs = yield* FileSystem.FileSystem;
    const granted = Effect.succeed("granted" as const);

    const screenshot = Effect.fn("ScreenCaptureLinux.screenshot")(function* (file: string) {
      const output = yield* mainOutput;
      yield* runToolOk(spawner, "grim", [...(output === null ? [] : ["-o", output]), file]).pipe(
        Effect.timeoutOrElse({
          duration: screenshotTimeout,
          orElse: () => Effect.fail("screenshot timed out"),
        }),
        Effect.mapError(failed),
      );
    });

    const recordVideo = Effect.fn("ScreenCaptureLinux.recordVideo")(function* (file: string) {
      return yield* startVideo(file).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        Effect.provideService(FileSystem.FileSystem, fs),
      );
    });

    return ScreenCapture.of({
      permission: granted,
      requestPermission: granted,
      screenshot,
      // grim can't leave anything out, so there is nothing to check first (docs/internals/redaction.md).
      unattendedScreenshot: screenshot,
      recordVideo,
    });
  }),
);
