import { TextRecognizer } from "@kladd/core";
import { type OcrWord, TextRecognitionFailed } from "@kladd/domain";
import { Effect, Layer } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { runToolOk } from "./tools";

/**
 * The words of `tesseract <image> stdout tsv`: its level-5 rows, numbered into lines by their
 * block, paragraph and line, in the order tesseract reads them.
 */
export const parseTesseractTsv = (tsv: string): ReadonlyArray<OcrWord> => {
  const lines = new Map<string, number>();
  return tsv
    .split("\n")
    .slice(1)
    .map((row) => row.split("\t"))
    .flatMap((cols) => {
      const [level, , block, par, line, , x, y, width, height, , text] = cols;
      if (level !== "5" || text === undefined || text.trim() === "") return [];
      const key = `${block}.${par}.${line}`;
      if (!lines.has(key)) lines.set(key, lines.size);
      return [
        {
          text: text.trim(),
          line: lines.get(key) ?? 0,
          x: Number(x),
          y: Number(y),
          width: Number(width),
          height: Number(height),
        },
      ];
    });
};

/**
 * Linux TextRecognizer: tesseract, when it is installed, in the languages it has (`eng` by
 * default; `nor` too when the student installs it). Without it, every periodic screenshot is
 * dropped. See docs/internals/linux.md.
 */
export const TextRecognizerLinux = Layer.effect(
  TextRecognizer,
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const languages = yield* runToolOk(spawner, "tesseract", ["--list-langs"]).pipe(
      Effect.map((result) => {
        const have = result.stdout.split("\n").map((l) => l.trim());
        return ["nor", "eng"].filter((lang) => have.includes(lang)).join("+") || "eng";
      }),
      Effect.orElseSucceed(() => "eng"),
    );
    const recognize = Effect.fn("TextRecognizerLinux.recognize")(
      function* (image: string) {
        const result = yield* runToolOk(spawner, "tesseract", [
          image,
          "stdout",
          "-l",
          languages,
          "tsv",
        ]);
        return parseTesseractTsv(result.stdout);
      },
      Effect.mapError((reason) => new TextRecognitionFailed({ reason })),
    );
    return TextRecognizer.of({ recognize });
  }),
);
