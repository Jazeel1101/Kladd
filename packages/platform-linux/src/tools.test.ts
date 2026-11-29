import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { startRecorder } from "./tools";

/** A recorder as `sh -c script`, ready once `file` exists. */
const recorder = Effect.fn("test.recorder")(function* (script: string, file: string) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fs = yield* FileSystem.FileSystem;
  return yield* startRecorder(
    spawner,
    "sh",
    ["-c", script],
    fs.exists(file).pipe(Effect.orElseSucceed(() => false)),
    "5 seconds",
  );
});

// Recorders run under setpriv (util-linux), which macOS, where the check runs too, doesn't have.
describe.skipIf(process.platform !== "linux")("startRecorder", () => {
  it.live("succeeds once the recorder is ready, and stop lets it finish its file", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const file = `${yield* fs.makeTempDirectoryScoped()}/screen.mp4`;
      // Like gpu-screen-recorder: writes the file, and finishes it on SIGINT.
      const started = yield* recorder(
        `trap 'echo done >> "${file}"; exit 0' INT; echo start > "${file}"; while :; do sleep 0.05; done`,
        file,
      );
      yield* started.stop;
      assert.strictEqual(yield* fs.readFileString(file), "start\ndone\n");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live("fails with what the recorder said when it exits before it is ready", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const file = `${yield* fs.makeTempDirectoryScoped()}/audio.m4a`;
      const failure = yield* Effect.flip(recorder("echo 'no such source' >&2; exit 1", file));
      assert.include(failure, "no such source");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live("fails when a tool is not installed", () =>
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      // setpriv starts, then can't run it: the recorder never writes its file.
      const failure = yield* Effect.flip(
        startRecorder(spawner, "kladd-no-such-tool", [], Effect.succeed(false), "5 seconds"),
      );
      assert.include(failure, "kladd-no-such-tool");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
