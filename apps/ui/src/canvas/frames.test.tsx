import { assert, describe, it } from "@effect/vitest";
import { renderToString } from "react-dom/server";
import { frames } from "./frames";

describe("design canvas frames", () => {
  it("has one frame per code", () => {
    assert.strictEqual(new Set(frames.map((frame) => frame.code)).size, frames.length);
  });

  for (const frame of frames) {
    it(`${frame.code} ${frame.name} renders`, () => {
      assert.isAbove(renderToString(<>{frame.render()}</>).length, 0);
    });
  }
});
