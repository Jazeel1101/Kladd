import { dirname } from "node:path";
import { VideoFrames } from "@kladd/core";
import { VideoFrameFailed } from "@kladd/domain";
import { Effect, FileSystem, Layer } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { runToolOk } from "./tools";

/** Linux VideoFrames: one `ffmpeg` per frame, one `ffprobe` per duration. */
export const VideoFramesLinux = Layer.effect(
  VideoFrames,
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const fs = yield* FileSystem.FileSystem;
    const frameAt = Effect.fn("VideoFramesLinux.frameAt")(
      function* (video: string, t: number, out: string) {
        yield* fs.makeDirectory(dirname(out), { recursive: true }).pipe(Effect.mapError(String));
        yield* runToolOk(spawner, "ffmpeg", [
          "-nostdin",
          "-loglevel",
          "error",
          "-ss",
          String(t),
          "-i",
          video,
          "-frames:v",
          "1",
          "-q:v",
          "3",
          "-y",
          out,
        ]);
        // Past the end ffmpeg writes nothing and still exits 0.
        if (!(yield* fs.exists(out).pipe(Effect.orElseSucceed(() => false)))) {
          return yield* Effect.fail(`no frame at ${t} s in ${video}`);
        }
      },
      Effect.mapError((reason) => new VideoFrameFailed({ reason })),
    );
    const duration = Effect.fn("VideoFramesLinux.duration")(
      function* (media: string) {
        // A file cut off by a crash has no total in its header; ffprobe then counts its fragments.
        const { stdout } = yield* runToolOk(spawner, "ffprobe", [
          "-v",
          "error",
          "-show_entries",
          "format=duration",
          "-of",
          "default=noprint_wrappers=1:nokey=1",
          media,
        ]);
        const seconds = Number(stdout);
        if (stdout === "" || !Number.isFinite(seconds)) {
          return yield* Effect.fail(`no duration for ${media}: ${stdout}`);
        }
        return seconds;
      },
      Effect.mapError((reason) => new VideoFrameFailed({ reason })),
    );
    return VideoFrames.of({ frameAt, duration });
  }),
);
