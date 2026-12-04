import { Redactor } from "@kladd/core";
import { type OcrWord, Redaction, RedactionFailed } from "@kladd/domain";
import { Effect, Layer, Schema, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

/** Where the redaction sidecar is: its standalone Python and `kladd_redact.py` (../../redact). */
export interface RedactSidecar {
  readonly python: string;
  readonly script: string;
}

/** Loading spaCy and Presidio takes a few seconds; a first run from a cold disk, longer. */
const redactTimeout = "2 minutes";

const decodeRedaction = Schema.decodeEffect(Schema.fromJsonString(Redaction));

const text = <E>(stream: Stream.Stream<Uint8Array, E>) =>
  stream.pipe(Stream.decodeText(), Stream.mkString);

/**
 * Redactor through Microsoft Presidio in the bundled Python sidecar, one process per screenshot,
 * isolated (`-I`) from the student's own Python. See docs/internals/redaction.md.
 */
export const RedactorPresidio = (sidecar: RedactSidecar) =>
  Layer.effect(
    Redactor,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

      const redact = Effect.fn("RedactorPresidio.redact")(
        function* (image: string, words: ReadonlyArray<OcrWord>, out: string) {
          const request = new TextEncoder().encode(JSON.stringify({ image, out, words }));
          const handle = yield* spawner.spawn(
            ChildProcess.make(sidecar.python, ["-I", sidecar.script], {
              stdin: Stream.make(request),
            }),
          );
          const [stdout, stderr, exitCode] = yield* Effect.all(
            [text(handle.stdout), text(handle.stderr), handle.exitCode],
            { concurrency: "unbounded" },
          );
          if (Number(exitCode) !== 0) {
            const said = stderr.trim().split("\n").slice(-3).join(" ");
            return yield* new RedactionFailed({ reason: `exit ${exitCode}: ${said}` });
          }
          return yield* decodeRedaction(stdout);
        },
        Effect.scoped,
        Effect.timeoutOrElse({
          duration: redactTimeout,
          orElse: () => Effect.fail(new RedactionFailed({ reason: "redaction timed out" })),
        }),
        Effect.mapError((cause) =>
          cause instanceof RedactionFailed ? cause : new RedactionFailed({ reason: String(cause) }),
        ),
      );

      return Redactor.of({ redact });
    }),
  );
