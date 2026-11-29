import { Effect, Fiber, Schedule, Stream } from "effect";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";

type Spawner = ChildProcessSpawner.ChildProcessSpawner["Service"];

/** Failures are only a reason here: each port turns it into its own tagged error. */
export const reasonOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

const text = <E>(stream: Stream.Stream<Uint8Array, E>) =>
  stream.pipe(
    Stream.decodeText(),
    Stream.mkString,
    Effect.map((s) => s.trim()),
  );

interface ToolResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

/**
 * Runs a command line tool (grim, ffmpeg, whisper-cli) to completion. Fails, with the reason, only
 * when it can't be started, such as when it isn't installed. Interrupting it kills the tool.
 */
const runTool = (spawner: Spawner, command: string, args: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const handle = yield* spawner.spawn(ChildProcess.make(command, args));
    const [stdout, stderr, exitCode] = yield* Effect.all(
      [text(handle.stdout), text(handle.stderr), handle.exitCode],
      { concurrency: "unbounded" },
    );
    return { stdout, stderr, exitCode: Number(exitCode) } satisfies ToolResult;
  }).pipe(
    Effect.scoped,
    Effect.mapError((cause) => `${command}: ${reasonOf(cause)}`),
  );

/** Like runTool, but a non-zero exit is a failure too, with what the tool printed. */
export const runToolOk = (spawner: Spawner, command: string, args: ReadonlyArray<string>) =>
  runTool(spawner, command, args).pipe(
    Effect.filterOrFail(
      (result) => result.exitCode === 0,
      (result) => `${command} exited with ${result.exitCode}: ${result.stderr || result.stdout}`,
    ),
  );

/** A recorder started by startRecorder. */
interface Recorder {
  /** SIGINT, which makes the recorder finish its file, then waits for it to exit. */
  readonly stop: Effect.Effect<void, string>;
}

/**
 * Starts a long-running recorder (gpu-screen-recorder, ffmpeg) and succeeds once `ready` does,
 * polled every 100 ms for up to `timeout`. Closing the scope stops it too, but can't report a
 * failure. Fails if it exits or never gets ready. If Kladd dies (a crash, a force quit) the
 * recorder gets SIGINT from the kernel (`setpriv --pdeathsig`) and finishes its file, instead of
 * recording on with no one to stop it.
 */
export const startRecorder = Effect.fn("tools.startRecorder")(function* (
  spawner: Spawner,
  command: string,
  args: ReadonlyArray<string>,
  ready: Effect.Effect<boolean>,
  timeout: "10 seconds" | "5 seconds",
) {
  const handle = yield* spawner
    .spawn(
      ChildProcess.make("setpriv", ["--pdeathsig", "INT", "--", command, ...args], {
        killSignal: "SIGINT",
        forceKillAfter: "10 seconds",
      }),
    )
    .pipe(Effect.mapError((cause) => `${command}: ${reasonOf(cause)}`));
  const stderr = yield* Effect.forkScoped(text(handle.stderr));
  yield* Effect.forkScoped(Stream.runDrain(handle.stdout));
  const exited = Effect.gen(function* () {
    const code = Number(yield* handle.exitCode.pipe(Effect.mapError(reasonOf)));
    if (code === 0 || code === 130 || code === 255) return;
    const said = yield* Fiber.join(stderr).pipe(Effect.orElseSucceed(() => ""));
    return yield* Effect.fail(
      `${command} exited with ${code}: ${said.split("\n").slice(-3).join(" ")}`,
    );
  });
  const isRunning = handle.isRunning.pipe(Effect.orElseSucceed(() => false));

  yield* Effect.gen(function* () {
    if (!(yield* isRunning)) return yield* Effect.fail("exited");
    return yield* ready;
  }).pipe(
    Effect.repeat({ schedule: Schedule.spaced("100 millis"), until: (done) => done }),
    Effect.timeoutOrElse({ duration: timeout, orElse: () => Effect.fail("timed out") }),
    Effect.catch((why) =>
      exited.pipe(Effect.andThen(Effect.fail(`${command} did not start recording (${why})`))),
    ),
  );

  // Killing an already-exited recorder fails; its exit status is the real answer either way.
  const stop = handle
    .kill({ killSignal: "SIGINT", forceKillAfter: "10 seconds" })
    .pipe(Effect.ignore, Effect.andThen(exited));
  return { stop } satisfies Recorder;
});
