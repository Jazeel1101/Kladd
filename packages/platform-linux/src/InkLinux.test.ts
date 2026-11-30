import { assert, describe, it } from "@effect/vitest";
import { InkCanvasLog, InkCanvasTest } from "@kladd/core/testing";
import type { InkPoint, Mark } from "@kladd/domain";
import { Effect, Queue, Ref, Stream } from "effect";
import { TestClock } from "effect/testing";
import { type ModifierKey, drawInk, parseModifierKey } from "./InkLinux";

/** A clip's ink, driven by hand: modifier keys, the pointer, and the marks it writes. */
const clip = Effect.gen(function* () {
  const keys = yield* Queue.unbounded<ModifierKey>();
  const pointer = yield* Ref.make<InkPoint | null>(null);
  const marks = yield* Ref.make<ReadonlyArray<Mark>>([]);
  const ink = yield* drawInk(
    Stream.fromQueue(keys),
    Ref.get(pointer),
    (mark) => Ref.update(marks, (all) => [...all, mark]),
    0,
  );
  const press = (key: ModifierKey["key"], down: boolean) =>
    Queue.offer(keys, { key, down }).pipe(Effect.andThen(TestClock.adjust("16 millis")));
  /** Moves the pointer `steps` times by (dx, dy), a poll apart. */
  const move = (from: InkPoint, dx: number, dy: number, steps: number) =>
    Effect.forEach(
      Array.from({ length: steps }, (_, i) => i),
      (i) =>
        Ref.set(pointer, [from[0] + dx * i, from[1] + dy * i]).pipe(
          Effect.andThen(TestClock.adjust("16 millis")),
        ),
      { discard: true },
    );
  const frames = Effect.flatMap(InkCanvasLog, Ref.get);
  return { ink, press, move, marks: Ref.get(marks), frames };
});

describe("parseModifierKey", () => {
  it("reads Kladd's modifier events and nothing else", () => {
    assert.deepStrictEqual(parseModifierKey("custom>>kladd:ink:Shift_L:down"), {
      key: "Shift_L",
      down: true,
    });
    assert.deepStrictEqual(parseModifierKey("custom>>kladd:ink:Alt_R:up"), {
      key: "Alt_R",
      down: false,
    });
    assert.strictEqual(parseModifierKey("custom>>kladd:Control+Shift+C"), null);
    assert.strictEqual(parseModifierKey("activewindow>>kladd:ink:Shift_L:down"), null);
  });
});

describe("drawInk", () => {
  it.effect("draws a stroke while ⇧ is held, writes its mark when let go, then fades it", () =>
    Effect.gen(function* () {
      const { press, move, marks, frames } = yield* clip;
      yield* press("Shift_L", true);
      yield* move([100, 200], 3, 0, 10);
      const live = (yield* frames).at(-1);
      assert.strictEqual(live?.live?.length, 10);
      yield* press("Shift_L", false);
      const [mark] = yield* marks;
      assert.deepStrictEqual(mark?.points.at(-1), [127, 200]);
      assert.isTrue((mark?.end ?? 0) > (mark?.t ?? 0));
      assert.deepStrictEqual(
        (yield* frames).at(-1)?.fading.map((f) => f.points.length),
        [10],
      );
      yield* TestClock.adjust("1400 millis");
      assert.deepStrictEqual((yield* frames).at(-1), { live: null, fading: [] });
    }).pipe(Effect.scoped, Effect.provide(InkCanvasTest)),
  );

  it.effect("draws nothing for typing with ⇧ or for ⇧ with another modifier", () =>
    Effect.gen(function* () {
      const { press, move, marks, frames } = yield* clip;
      // A capital: ⇧ held while the pointer barely moves.
      yield* press("Shift_R", true);
      yield* move([50, 50], 1, 0, 3);
      yield* press("Shift_R", false);
      // ⌥⇧C, with the pointer moving, then ⌥ let go before ⇧.
      yield* press("Alt_L", true);
      yield* press("Shift_L", true);
      yield* move([0, 0], 5, 5, 10);
      yield* press("Alt_L", false);
      yield* move([50, 50], 5, 5, 10);
      yield* press("Shift_L", false);
      assert.deepStrictEqual(yield* marks, []);
      assert.deepStrictEqual(yield* frames, []);
    }).pipe(Effect.scoped, Effect.provide(InkCanvasTest)),
  );

  it.effect("stop writes the stroke being drawn and clears the canvas", () =>
    Effect.gen(function* () {
      const { ink, press, move, marks, frames } = yield* clip;
      yield* press("Shift_L", true);
      yield* move([10, 10], 0, 4, 5);
      yield* ink.stop;
      assert.strictEqual((yield* marks).length, 1);
      assert.deepStrictEqual((yield* frames).at(-1), { live: null, fading: [] });
    }).pipe(Effect.scoped, Effect.provide(InkCanvasTest)),
  );

  it.effect("draws without ⇧ while Annotate is on", () =>
    Effect.gen(function* () {
      const { ink, move, marks } = yield* clip;
      yield* ink.annotate(true);
      yield* move([10, 10], 0, 4, 5);
      yield* ink.annotate(false);
      yield* move([10, 30], 0, 4, 2);
      assert.strictEqual((yield* marks).length, 1);
    }).pipe(Effect.scoped, Effect.provide(InkCanvasTest)),
  );
});
