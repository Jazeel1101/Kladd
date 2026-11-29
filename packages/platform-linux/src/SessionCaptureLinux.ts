import { join } from "node:path";
import { ClipCapture, SessionCapture } from "@kladd/core";
import { type CaptureMode, clipFiles } from "@kladd/domain";
import { Context, Effect, FileSystem, Layer, Ref } from "effect";
import { ChildProcessSpawner } from "effect/process";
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
 * ffmpeg for `audio.m4a`. There is no ink yet: a clip writes no marks. See docs/internals/linux.md.
 */
export const SessionCaptureLinux = Layer.effectContext(
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const fs = yield* FileSystem.FileSystem;
    const inkLogged = yield* Ref.make(false);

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
      if (!(yield* Ref.getAndSet(inkLogged, true))) {
        yield* Effect.logInfo("Ink isn't on Linux yet: clips are recorded without marks");
      }
      // Video first: the clip's clock starts once it records, and ffmpeg's sound starts within a
      // few hundred ms of it, where gpu-screen-recorder takes about half a second to start.
      const video = yield* startVideo(join(dir, clipFiles.video)).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        Effect.provideService(FileSystem.FileSystem, fs),
      );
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
      const stop = Effect.gen(function* () {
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
      return { stop };
    });

    return Context.make(SessionCapture, SessionCapture.of({ start })).pipe(
      Context.add(ClipCapture, ClipCapture.of({ start: startClip })),
    );
  }),
);
