import { truncateSync } from "node:fs";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { VideoFrames } from "@kladd/core";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { runToolOk } from "./tools";
import { VideoFramesLinux } from "./VideoFramesLinux";

const layer = VideoFramesLinux.pipe(Layer.provideMerge(NodeServices.layer));

/** A 6 s video fragmented as a clip's `screen.mp4` is, with a keyframe every 2 s. */
const fragmentedVideo = Effect.fn("test.fragmentedVideo")(function* (file: string) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  yield* runToolOk(spawner, "ffmpeg", [
    "-nostdin",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc=size=320x200:rate=30:duration=6",
    "-c:v",
    "libx264",
    "-g",
    "60",
    "-movflags",
    "frag_keyframe+empty_moov+delay_moov",
    "-y",
    file,
  ]);
});

// Needs ffmpeg and ffprobe, which a Linux machine running Kladd has and the macOS check may not.
describe.skipIf(process.platform !== "linux")("VideoFramesLinux", () => {
  it.live("a fragmented video cut off by a crash still plays, up to its last fragment", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const frames = yield* VideoFrames;
      const file = `${yield* fs.makeTempDirectoryScoped()}/screen.mp4`;
      yield* fragmentedVideo(file).pipe(Effect.orDie);
      assert.closeTo(yield* frames.duration(file), 6, 0.1);
      // Cut off two thirds in, as a crash leaves it.
      const { size } = yield* fs.stat(file);
      truncateSync(file, Math.floor((Number(size) * 2) / 3));
      const cut = yield* frames.duration(file);
      assert.isAbove(cut, 1.9);
      assert.isBelow(cut, 6);
      yield* frames.frameAt(file, 1, `${file}.jpg`);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.live("a file that doesn't play has no duration", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const file = `${yield* fs.makeTempDirectoryScoped()}/audio.m4a`;
      yield* fs.writeFileString(file, "not a video");
      const failure = yield* Effect.flip((yield* VideoFrames).duration(file));
      assert.strictEqual(failure._tag, "VideoFrameFailed");
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );
});
