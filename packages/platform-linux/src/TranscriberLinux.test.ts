import * as NodeServices from "@effect/platform-node/NodeServices";
import { Transcriber } from "@kladd/core";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer } from "effect";
import { TranscriberLinux, parseWhisperJson, pickModel } from "./TranscriberLinux";

// What `whisper-cli -oj` writes, trimmed of system info and parameters.
const whisperJson = JSON.stringify({
  result: { language: "no" },
  transcription: [
    {
      timestamps: { from: "00:00:00,000", to: "00:00:02,500" },
      offsets: { from: 0, to: 2500 },
      text: " Her ser du feilen.",
    },
    { timestamps: {}, offsets: { from: 2500, to: 4000 }, text: " [BLANK_AUDIO]" },
    { timestamps: {}, offsets: { from: 4000, to: 6120 }, text: " Så retter jeg den." },
  ],
});

describe("parseWhisperJson", () => {
  it.effect("turns whisper.cpp's segments into transcript lines, without blanks", () =>
    Effect.gen(function* () {
      const { language, lines } = yield* parseWhisperJson(whisperJson);
      assert.strictEqual(language, "no");
      assert.deepStrictEqual(
        lines.map((line) => JSON.parse(line)),
        [
          { t: 0, end: 2.5, text: "Her ser du feilen." },
          { t: 4, end: 6.12, text: "Så retter jeg den." },
        ],
      );
    }),
  );
});

describe("pickModel", () => {
  it("prefers large-v3-turbo among whisper.cpp models, and ignores other files", () => {
    assert.strictEqual(
      pickModel(["ggml-base.bin", "ggml-large-v3-turbo.bin", "notes.txt"]),
      "ggml-large-v3-turbo.bin",
    );
    assert.strictEqual(pickModel(["ggml-base.bin", "ggml-small.bin"]), "ggml-small.bin");
    assert.isNull(pickModel(["openai_whisper-large-v3-v20240930_turbo"]));
  });
});

describe("TranscriberLinux", () => {
  it.effect("reports transcription as unavailable without whisper-cli or a model", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const dir = yield* fs.makeTempDirectoryScoped();
      const failure = yield* Effect.flip(
        Effect.flatMap(Transcriber, (transcriber) => transcriber.prepare).pipe(
          Effect.provide(TranscriberLinux(dir).pipe(Layer.provide(NodeServices.layer))),
        ),
      );
      assert.strictEqual(failure._tag, "TranscriptionFailed");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
