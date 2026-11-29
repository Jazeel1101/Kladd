import { join } from "node:path";
import { Transcriber } from "@kladd/core";
import { TranscriptSegment, TranscriptionFailed } from "@kladd/domain";
import { Effect, FileSystem, Layer, Schema } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { runToolOk } from "./tools";

const failed = (reason: string) => new TranscriptionFailed({ reason });

/** What `whisper-cli -oj` writes: offsets in milliseconds, and the language it detected. */
const WhisperJson = Schema.Struct({
  result: Schema.Struct({ language: Schema.String }),
  transcription: Schema.Array(
    Schema.Struct({
      offsets: Schema.Struct({ from: Schema.Finite, to: Schema.Finite }),
      text: Schema.String,
    }),
  ),
});

/** whisper.cpp's JSON as `transcript.jsonl` lines and the detected language. Blank segments go. */
export const parseWhisperJson = Effect.fn("TranscriberLinux.parse")(function* (json: string) {
  const parsed = yield* Schema.decodeEffect(Schema.fromJsonString(WhisperJson))(json);
  const lines = yield* Effect.forEach(
    parsed.transcription
      .map((s) => ({ t: s.offsets.from / 1000, end: s.offsets.to / 1000, text: s.text.trim() }))
      .filter((s) => s.text !== "" && s.text !== "[BLANK_AUDIO]"),
    (segment) => Schema.encodeEffect(Schema.fromJsonString(TranscriptSegment))(segment),
  );
  return { language: parsed.result.language, lines };
});

/**
 * The model to run: a whisper.cpp `ggml-*.bin` the student put in `modelDir`, large-v3-turbo
 * first. Kladd never downloads one on Linux.
 */
export const pickModel = (files: ReadonlyArray<string>): string | null => {
  const models = files.filter((f) => f.startsWith("ggml-") && f.endsWith(".bin")).sort();
  return models.find((f) => f.includes("large-v3-turbo")) ?? models.at(-1) ?? null;
};

/**
 * Linux Transcriber: whisper.cpp's `whisper-cli` when it is on PATH, with a model in `modelDir`.
 * Without either, prepare and transcribe fail with TranscriptionFailed, and clips stay
 * untranscribed while the session and its summary go on. ffmpeg turns the clip's sound into the
 * 16 kHz WAV whisper-cli reads. See docs/internals/linux.md.
 */
export const TranscriberLinux = (modelDir: string) =>
  Layer.effect(
    Transcriber,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const fs = yield* FileSystem.FileSystem;

      const ready = Effect.gen(function* () {
        yield* runToolOk(spawner, "whisper-cli", ["--help"]).pipe(
          Effect.mapError(() => "whisper-cli (whisper.cpp) is not installed"),
        );
        const files = yield* fs.readDirectory(modelDir).pipe(Effect.orElseSucceed(() => []));
        const model = pickModel(files);
        if (model === null) return yield* Effect.fail(`no ggml-*.bin model in ${modelDir}`);
        return join(modelDir, model);
      }).pipe(Effect.mapError(failed));

      const prepare = ready.pipe(Effect.asVoid, Effect.withSpan("TranscriberLinux.prepare"));

      const transcribe = Effect.fn("TranscriberLinux.transcribe")(
        function* (audioFile: string, transcriptFile: string) {
          const model = yield* ready;
          const tmp = yield* fs.makeTempDirectoryScoped().pipe(Effect.mapError(String));
          const wav = join(tmp, "audio.wav");
          yield* runToolOk(spawner, "ffmpeg", [
            "-nostdin",
            "-loglevel",
            "error",
            "-i",
            audioFile,
            "-ar",
            "16000",
            "-ac",
            "1",
            "-c:a",
            "pcm_s16le",
            wav,
          ]);
          const base = join(tmp, "transcript");
          yield* runToolOk(spawner, "whisper-cli", [
            "-m",
            model,
            "-f",
            wav,
            "-l",
            "auto",
            "-oj",
            "-of",
            base,
            "-np",
          ]);
          const json = yield* fs.readFileString(`${base}.json`).pipe(Effect.mapError(String));
          const { language, lines } = yield* parseWhisperJson(json).pipe(Effect.mapError(String));
          // Written even when nobody spoke: a clip with sound is finished only once it has one.
          yield* fs
            .writeFileString(transcriptFile, lines.map((line) => `${line}\n`).join(""))
            .pipe(Effect.mapError(String));
          return language;
        },
        Effect.scoped,
        Effect.mapError((cause) => (cause instanceof TranscriptionFailed ? cause : failed(cause))),
      );

      return Transcriber.of({ prepare, transcribe });
    }),
  );
