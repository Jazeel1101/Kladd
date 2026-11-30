import { join } from "node:path";
import { ClipCapture, InkCanvas, SessionCapture } from "@kladd/core";
import { type CaptureMode, clipFiles } from "@kladd/domain";
import { Clock, Context, Effect, FileSystem, Layer } from "effect";
import { ChildProcessSpawner } from "effect/process";
import {
  drawInk,
  hyprlandModifierKeys,
  inkLayout,
  pointerOn,
  unbindModifierKeys,
} from "./InkLinux";
import { onHyprland } from "./hyprland";
import { startVideo } from "./ScreenCaptureLinux";
import { startRecorder } from "./tools";

/**
 * ffmpeg's arguments to record the default microphone (PulseAudio or PipeWire) into `file`,
 * fragmented every second and flushed, so a file cut off by a crash still plays up to then.
 */
export const audioArgs = (file: string): ReadonlyArray<string> => [
  "-nostdin",
  "-hide_banner",
  "-loglevel",
  "error",
  "-f",
  "pulse",
  "-i",
  "default",
  "-c:a",
  "aac",
  "-b:a",
  "96k",
  "-movflags",
  "+empty_moov+delay_moov",
  "-frag_duration",
  "1000000",
  "-flush_packets",
  "1",
  "-y",
  file,
];

/**
 * Linux SessionCapture and ClipCapture. Unlike macOS, nothing stops two captures from running at
 * once, so a session needs no long-running process of its own: it writes nothing (manual mode;
 * auto mode is recorded as manual), and each clip runs gpu-screen-recorder for `screen.mp4` and
 * ffmpeg for `audio.m4a`, while InkLinux draws its strokes on InkCanvas and into `marks.jsonl`.
 * See docs/internals/linux.md.
 */
export const SessionCaptureLinux = Layer.effectContext(
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const fs = yield* FileSystem.FileSystem;
    const canvas = yield* InkCanvas;
    // A Kladd killed mid-clip left its ink binds. They pass every key on, but needn't stay.
    if (onHyprland()) yield* unbindModifierKeys;

    const start = Effect.fn("SessionCaptureLinux.start")(function* (
      _dir: string,
      mode: CaptureMode,
    ) {
      if (mode === "auto") {
        yield* Effect.logWarning("Auto capture isn't on Linux yet; the session records as manual");
      }
      return { stop: Effect.void };
    });

    const startClip = Effect.fn("SessionCaptureLinux.startClip")(function* (dir: string) {
      // Video first: the clip's clock starts once it records, and ffmpeg's sound starts within a
      // few hundred ms of it, where gpu-screen-recorder takes about half a second to start.
      const video = yield* startVideo(join(dir, clipFiles.video)).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        Effect.provideService(FileSystem.FileSystem, fs),
      );
      const recording = yield* Clock.currentTimeMillis;
      const audioFile = join(dir, clipFiles.audio);
      // Without a microphone the clip records without sound, as macOS does when it is denied.
      const audio = yield* startRecorder(
        spawner,
        "ffmpeg",
        audioArgs(audioFile),
        fs.exists(audioFile).pipe(Effect.orElseSucceed(() => false)),
        "5 seconds",
      ).pipe(
        Effect.tapError((reason) => Effect.logWarning("The clip records without sound", reason)),
        Effect.option,
      );
      // Without Hyprland's layout the clip records without ink.
      const ink = yield* inkLayout.pipe(
        Effect.flatMap(({ main, origin }) =>
          main === null
            ? Effect.fail("no main display")
            : drawInk(
                hyprlandModifierKeys,
                pointerOn(main, origin),
                (mark) =>
                  fs
                    .writeFileString(join(dir, clipFiles.marks), `${JSON.stringify(mark)}\n`, {
                      flag: "a",
                    })
                    .pipe(
                      Effect.catch((error) => Effect.logWarning("Could not write a mark", error)),
                    ),
                recording,
              ).pipe(Effect.provideService(InkCanvas, canvas)),
        ),
        Effect.tapError((reason) => Effect.logWarning("The clip records without ink", reason)),
        Effect.option,
      );
      const stop = Effect.gen(function* () {
        if (ink._tag === "Some") yield* ink.value.stop;
        const [videoDone] = yield* Effect.all(
          [
            Effect.exit(video.stop),
            audio._tag === "Some"
              ? audio.value.stop.pipe(
                  Effect.catch((reason) =>
                    Effect.logWarning("The clip's sound did not finish", reason),
                  ),
                )
              : Effect.void,
          ],
          { concurrency: "unbounded" },
        );
        yield* videoDone;
      }).pipe(Effect.withSpan("SessionCaptureLinux.stopClip"));
      return {
        stop,
        annotate: (on: boolean) => (ink._tag === "Some" ? ink.value.annotate(on) : Effect.void),
      };
    });

    return Context.make(SessionCapture, SessionCapture.of({ start })).pipe(
      Context.add(ClipCapture, ClipCapture.of({ start: startClip })),
    );
  }),
);
