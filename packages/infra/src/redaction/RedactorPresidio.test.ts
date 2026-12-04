import * as NodeServices from "@effect/platform-node/NodeServices";
import { Redactor } from "@kladd/core";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { RedactorPresidio } from "./RedactorPresidio";

const redactDir = decodeURIComponent(new URL("../../redact", import.meta.url).pathname);
const python = `${redactDir}/.build/python/bin/python3`;
const sidecar = { python, script: `${redactDir}/kladd_redact.py` };

const word = (text: string, line: number, x: number) => ({
  text,
  line,
  x,
  y: line * 40,
  width: text.length * 12,
  height: 20,
});

/** Runs Python in the sidecar's own interpreter, as a test fixture. */
const runPython = (code: string) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const handle = yield* spawner.spawn(ChildProcess.make(python, ["-I", "-c", code]));
    const [out] = yield* Effect.all(
      [handle.stdout.pipe(Stream.decodeText(), Stream.mkString), handle.exitCode],
      { concurrency: "unbounded" },
    );
    return out.trim();
  }).pipe(Effect.scoped);

/** The sidecar is built by `vp run @kladd/infra#build:redact`; without it there is nothing to run. */
const skipUnbuilt = Effect.fn("skipUnbuilt")(function* (ctx: { readonly skip: () => void }) {
  if (!(yield* (yield* FileSystem.FileSystem).exists(python))) ctx.skip();
});

describe("RedactorPresidio", () => {
  it.effect(
    "blacks out and replaces names, e-mail addresses, phone numbers and keys, and nothing else",
    (ctx) =>
      Effect.gen(function* () {
        yield* skipUnbuilt(ctx);
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const dir = yield* fs.makeTempDirectoryScoped();
        const image = path.join(dir, "raw.png");
        const out = path.join(dir, "screen.png");
        yield* runPython(
          `from PIL import Image; Image.new("RGB", (900, 200), "white").save(${JSON.stringify(image)})`,
        );
        const words = [
          ...["Notes", "from", "Kari", "Nordmann", "about", "React"].map((t, i) =>
            word(t, 1, 10 + i * 120),
          ),
          ...["Mail", "kari.nordmann@example.com", "or", "+47", "912", "34", "567"].map((t, i) =>
            word(t, 2, 10 + i * 110),
          ),
          ...["Token", "ghp_abcdefghijklmnopqrstuvwxyz0123456789"].map((t, i) =>
            word(t, 3, 10 + i * 100),
          ),
        ];

        const result = yield* (yield* Redactor).redact(image, words, out);

        assert.strictEqual(
          result.text,
          "Notes from <PERSON> about React\nMail <EMAIL_ADDRESS> or <PHONE_NUMBER>\nToken <SECRET>",
        );
        assert.deepStrictEqual(result.entities, [
          "EMAIL_ADDRESS",
          "PERSON",
          "PHONE_NUMBER",
          "SECRET",
        ]);
        // Inside "Kari" is black; inside "Notes" is not.
        const pixels = yield* runPython(
          `from PIL import Image; i = Image.open(${JSON.stringify(out)}); print(i.getpixel((255, 50)), i.getpixel((20, 50)))`,
        );
        assert.strictEqual(pixels, "(0, 0, 0) (255, 255, 255)");
      }).pipe(
        Effect.provide(RedactorPresidio(sidecar).pipe(Layer.provideMerge(NodeServices.layer))),
      ),
    60_000,
  );

  it.effect(
    "fails with RedactionFailed when the image is missing",
    (ctx) =>
      Effect.gen(function* () {
        yield* skipUnbuilt(ctx);
        const error = yield* (yield* Redactor)
          .redact("/nonexistent.png", [], "/tmp/x.png")
          .pipe(Effect.flip);
        assert.strictEqual(error._tag, "RedactionFailed");
      }).pipe(
        Effect.provide(RedactorPresidio(sidecar).pipe(Layer.provideMerge(NodeServices.layer))),
      ),
    60_000,
  );
  it.effect(
    "redacts a private key's whole block, and to the end when its END line is off screen",
    (ctx) =>
      Effect.gen(function* () {
        yield* skipUnbuilt(ctx);
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const dir = yield* fs.makeTempDirectoryScoped();
        const image = path.join(dir, "raw.png");
        yield* runPython(
          `from PIL import Image; Image.new("RGB", (900, 300), "white").save(${JSON.stringify(image)})`,
        );
        const lines = [
          "-----BEGIN OPENSSH PRIVATE KEY-----",
          "b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQ",
          "-----END OPENSSH PRIVATE KEY-----",
          "done",
        ];
        const words = lines.flatMap((line, n) =>
          line.split(" ").map((t, i) => word(t, n + 1, 10 + i * 150)),
        );
        const redactor = yield* Redactor;
        const whole = yield* redactor.redact(image, words, path.join(dir, "a.png"));
        assert.strictEqual(whole.text, "<SECRET>\ndone");
        const cut = yield* redactor.redact(
          image,
          words.filter((w) => w.line <= 2),
          path.join(dir, "b.png"),
        );
        assert.strictEqual(cut.text, "<SECRET>");
      }).pipe(
        Effect.provide(RedactorPresidio(sidecar).pipe(Layer.provideMerge(NodeServices.layer))),
      ),
    60_000,
  );
  it.effect(
    "redacts keys as OCR reads them: spaced PEM dashes, a trailing dash, a labelled secret",
    (ctx) =>
      Effect.gen(function* () {
        yield* skipUnbuilt(ctx);
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const dir = yield* fs.makeTempDirectoryScoped();
        const image = path.join(dir, "raw.png");
        yield* runPython(
          `from PIL import Image; Image.new("RGB", (900, 300), "white").save(${JSON.stringify(image)})`,
        );
        const lines = [
          "----- BEGIN OPENSSH PRIVATE KEY -----",
          "b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQ",
          "----- END OPENSSH PRIVATE KEY -----",
          "key AIzaSyA1234567890abcdefghijklmnopqrstu- here",
          "aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
        ];
        const words = lines.flatMap((line, n) =>
          line.split(" ").map((t, i) => word(t, n + 1, 10 + i * 100)),
        );
        const result = yield* (yield* Redactor).redact(image, words, path.join(dir, "out.png"));
        assert.strictEqual(
          result.text,
          "<SECRET>\nkey <SECRET> here\naws_secret_access_key<SECRET>",
        );
      }).pipe(
        Effect.provide(RedactorPresidio(sidecar).pipe(Layer.provideMerge(NodeServices.layer))),
      ),
    60_000,
  );
});
