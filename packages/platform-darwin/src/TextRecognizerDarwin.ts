import { TextRecognizer } from "@kladd/core";
import { OcrWord, TextRecognitionFailed } from "@kladd/domain";
import { Effect, Layer, Schema } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { type CaptureHelper, describeFailure, runHelper } from "./helper";

const decodeWords = Schema.decodeEffect(Schema.fromJsonString(Schema.Array(OcrWord)));

/** macOS TextRecognizer: `kladd-capture ocr`, Vision in accurate mode, one process per image. */
export const TextRecognizerDarwin = (helper: CaptureHelper) =>
  Layer.effect(
    TextRecognizer,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const recognize = Effect.fn("TextRecognizerDarwin.recognize")(
        function* (image: string) {
          const result = yield* runHelper(spawner, helper, ["ocr", "--image", image]);
          if (result.exitCode !== 0) {
            return yield* new TextRecognitionFailed({ reason: describeFailure(result) });
          }
          return yield* decodeWords(result.stdout);
        },
        Effect.mapError((cause) =>
          cause instanceof TextRecognitionFailed
            ? cause
            : new TextRecognitionFailed({ reason: String(cause) }),
        ),
      );
      return TextRecognizer.of({ recognize });
    }),
  );
