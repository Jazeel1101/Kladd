import { assert, describe, it } from "@effect/vitest";
import { adapterFor, type FocusSnapshot } from "@kladd/domain";
import { Generic } from "../Generic";
import { Notion } from "./Notion";

// A real Notion window on Linux (`hyprctl activewindow -j`): the class is its only id.
const linux: FocusSnapshot = {
  app: { bundleId: "notion", name: "notion" },
  window: { x: 12, y: 38, width: 2536, height: 1390 },
  title: "Dragon Simulator mod",
  element: null,
  caret: null,
  selection: [],
};
const mac: FocusSnapshot = { ...linux, app: { bundleId: "notion.id", name: "Notion" } };

describe("Notion", () => {
  it("is picked by its macOS bundle id and its Linux window class", () => {
    assert.strictEqual(adapterFor([Notion], Generic, linux), Notion);
    assert.strictEqual(adapterFor([Notion], Generic, mac), Notion);
  });

  it("reports the open page, under the app's own name", () => {
    assert.deepStrictEqual(Notion.target(linux), {
      app: "Notion",
      document: "Dragon Simulator mod",
    });
  });

  it("reports no page when the title is missing or only the app's name", () => {
    assert.isNull(Notion.target({ ...linux, title: null }).document);
    assert.isNull(Notion.target({ ...linux, title: "Notion" }).document);
  });
});
