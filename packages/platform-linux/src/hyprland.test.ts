import { emptyFocus } from "@kladd/domain";
import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import {
  decodeActiveWindow,
  decodeMonitors,
  displaysOf,
  focusOf,
  originOf,
  parseEvent,
} from "./hyprland";
import { hyprlandKeys, shortcutEvent } from "./hyprlandHost";

const monitor = (fields: Record<string, unknown>) => ({
  id: 0,
  name: "DP-1",
  description: "Samsung",
  width: 1920,
  height: 1080,
  refreshRate: 60,
  x: 0,
  y: 0,
  scale: 1,
  transform: 0,
  reserved: [0, 26, 0, 0],
  focused: false,
  disabled: false,
  ...fields,
});

// Three monitors as `hyprctl monitors -j` lists them: one left of and below the layout origin.
const monitorsJson = JSON.stringify([
  monitor({ id: 0, name: "HDMI-A-1", width: 1920, height: 1200, x: -1920, y: 80 }),
  monitor({ id: 2, name: "DP-2", width: 2560, height: 1440, x: 0, y: 0, focused: true }),
  monitor({ id: 1, name: "DP-1", width: 1920, height: 1080, x: 2560, y: 0 }),
]);

// `hyprctl activewindow -j` for the Notion desktop app, trimmed of fields Kladd doesn't read.
const notionJson = JSON.stringify({
  address: "0x561fbff75280",
  mapped: true,
  at: [12, 38],
  size: [2536, 1390],
  workspace: { id: 31, name: "31" },
  floating: false,
  monitor: 2,
  class: "notion",
  title: "Dragon Simulator mod",
  pid: 5414,
  xwayland: false,
  pinned: false,
});

describe("parseEvent", () => {
  it("splits socket2 lines at the first >>, titles with commas and >> included", () => {
    assert.deepStrictEqual(parseEvent("activewindow>>notion,Plan, draft >> v2"), {
      name: "activewindow",
      data: "notion,Plan, draft >> v2",
    });
    assert.deepStrictEqual(parseEvent("custom>>kladd:Control+Shift+C"), {
      name: "custom",
      data: "kladd:Control+Shift+C",
    });
    assert.isNull(parseEvent("no separator"));
    assert.isNull(parseEvent(">>no name"));
  });
});

describe("displaysOf", () => {
  it.effect(
    "puts the monitor at the layout origin first, in XWayland's coordinates, minus bars",
    () =>
      Effect.gen(function* () {
        const monitors = yield* decodeMonitors(monitorsJson);
        assert.deepStrictEqual(originOf(monitors), { x: -1920, y: 0 });
        assert.deepStrictEqual(displaysOf(monitors), [
          {
            name: "DP-2",
            bounds: { x: 1920, y: 0, width: 2560, height: 1440 },
            workArea: { x: 1920, y: 26, width: 2560, height: 1414 },
          },
          {
            name: "HDMI-A-1",
            bounds: { x: 0, y: 80, width: 1920, height: 1200 },
            workArea: { x: 0, y: 106, width: 1920, height: 1174 },
          },
          {
            name: "DP-1",
            bounds: { x: 4480, y: 0, width: 1920, height: 1080 },
            workArea: { x: 4480, y: 26, width: 1920, height: 1054 },
          },
        ]);
      }),
  );

  it.effect(
    "sizes a scaled, rotated monitor in layout pixels, and falls back to the lowest id",
    () =>
      Effect.gen(function* () {
        const monitors = yield* decodeMonitors(
          JSON.stringify([
            monitor({ id: 3, name: "eDP-1", width: 2880, height: 1800, x: 100, y: 0, scale: 2 }),
            monitor({ id: 1, name: "DP-3", x: 1540, y: 0, transform: 1 }),
          ]),
        );
        assert.deepStrictEqual(
          displaysOf(monitors).map((d) => [d.name, d.bounds]),
          [
            ["DP-3", { x: 1540, y: 0, width: 1080, height: 1920 }],
            ["eDP-1", { x: 100, y: 0, width: 1440, height: 900 }],
          ],
        );
      }),
  );
});

describe("focusOf", () => {
  it.effect("reads the focused window, its title and its app's name, in overlay coordinates", () =>
    Effect.gen(function* () {
      const active = yield* decodeActiveWindow(notionJson);
      assert.isTrue("address" in active);
      if (!("address" in active)) return;
      const names: Record<string, string> = { notion: "Notion" };
      assert.deepStrictEqual(
        focusOf(active, { x: -1920, y: 0 }, (c) => names[c] ?? c),
        {
          app: { bundleId: "notion", name: "Notion" },
          window: { x: 1932, y: 38, width: 2536, height: 1390 },
          title: "Dragon Simulator mod",
          element: null,
          caret: null,
          selection: [],
        },
      );
    }),
  );

  it.effect("knows nothing when no window has focus", () =>
    Effect.gen(function* () {
      const active = yield* decodeActiveWindow("{}");
      assert.isFalse("address" in active);
      assert.deepStrictEqual(
        focusOf(null, { x: 0, y: 0 }, (c) => c),
        emptyFocus,
      );
    }),
  );
});

describe("Hyprland shortcuts", () => {
  it("turns Electron accelerators into Hyprland keys and Kladd's custom event", () => {
    assert.strictEqual(hyprlandKeys("Control+Shift+C"), "CTRL + SHIFT + C");
    assert.strictEqual(hyprlandKeys("Alt+Shift+C"), "ALT + SHIFT + C");
    assert.strictEqual(shortcutEvent("Alt+Shift+C"), "custom>>kladd:Alt+Shift+C");
  });
});
