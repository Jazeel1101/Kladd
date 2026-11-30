import { describe, expect, it } from "vite-plus/test";
import { type InkInput, type InkPoint, finishInk, markOf, noInk, pollInk } from "./Ink";

/** Polls once per point with ⇧ held unless `shift` is false, 10 ms apart from `from`; nothing may finish meanwhile. */
const draw = (
  input: InkInput,
  points: ReadonlyArray<InkPoint>,
  options: {
    readonly from?: number;
    readonly shift?: boolean;
    readonly otherModifiers?: boolean;
  } = {},
): InkInput =>
  points.reduce((now, point, index) => {
    const [next, finished] = pollInk(now, {
      shift: options.shift ?? true,
      otherModifiers: options.otherModifiers ?? false,
      point,
      at: (options.from ?? 1) + index / 100,
    });
    expect(finished).toBeNull();
    return next;
  }, input);

const line = Array.from({ length: 11 }, (_, i): InkPoint => [100 + i * 3, 200]);

describe("pollInk", () => {
  it("turns a stroke into a mark line once ⇧ is let go", () => {
    const drawn = draw(noInk, [...line, [130.4, 200.2]]);
    const [, finished] = pollInk(drawn, {
      shift: false,
      otherModifiers: false,
      point: [131, 200],
      at: 2,
    });
    // The last point is too close to keep; ⇧ let go at 2 s doesn't move `end`.
    expect(finished && JSON.stringify(markOf(finished))).toBe(
      `{"t":1,"end":1.1,"points":[[100,200],[103,200],[106,200],[109,200],[112,200],[115,200],[118,200],[121,200],[124,200],[127,200],[130,200]]}`,
    );
  });

  it("takes typing a capital for no stroke", () => {
    const drawn = draw(noInk, [
      [50, 50],
      [52, 51],
      [53, 50],
    ]);
    expect(pollInk(drawn, { shift: false, otherModifiers: false, point: [53, 50], at: 2 })[1]).toBe(
      null,
    );
  });

  it("draws nothing with ⇧ in a chord until ⇧ is let go", () => {
    // ⌥⇧C, then ⌥ is let go before ⇧.
    let input = draw(noInk, [[0, 0]], { otherModifiers: true });
    input = draw(input, line);
    expect(input.live).toBeNull();
    const [released, none] = pollInk(input, {
      shift: false,
      otherModifiers: false,
      point: null,
      at: 3,
    });
    expect(none).toBeNull();
    expect(finishInk(draw(released, line, { from: 4 }))?.t).toBe(4);
  });

  it("ends the stroke when the pointer leaves the main display", () => {
    const [, finished] = pollInk(draw(noInk, line), {
      shift: true,
      otherModifiers: false,
      point: null,
      at: 2,
    });
    expect(finished?.points).toHaveLength(line.length);
  });

  it("draws while annotating as if ⇧ were held", () => {
    const drawn = draw({ ...noInk, annotating: true }, line, { shift: false });
    expect(drawn.live?.points).toHaveLength(line.length);
    const [, finished] = pollInk(
      { ...drawn, annotating: false },
      { shift: false, otherModifiers: false, point: [131, 200], at: 2 },
    );
    expect(finished?.points).toHaveLength(line.length);
  });

  it("pauses annotating while another modifier is held", () => {
    // ⌘C while annotating: nothing draws while ⌘ is held, and drawing goes on once it is let go.
    const input = draw({ ...noInk, annotating: true }, [[0, 0]], {
      shift: false,
      otherModifiers: true,
    });
    expect(input.live).toBeNull();
    expect(finishInk(draw(input, line, { from: 2, shift: false }))?.t).toBe(2);
  });
});
