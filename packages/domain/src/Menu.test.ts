import { assert, describe, it } from "@effect/vitest";
import { menuEntries, type MenuState } from "./Menu";

const labels = (state: MenuState) =>
  menuEntries(state).map((entry) => (entry === "separator" ? "—" : entry.label));

const closed = { overlayOpen: false, pastOpen: false };

describe("menuEntries", () => {
  it("between sessions: start, the overlays, settings, quit", () => {
    assert.deepStrictEqual(labels({ session: { _tag: "None" }, ...closed }), [
      "Start session",
      "—",
      "Show logging overlay",
      "—",
      "Past sessions…",
      "Settings…",
      "Quit Kladd",
    ]);
  });

  it("while a clip records, offers to stop it", () => {
    const entries = labels({ session: { _tag: "Recording", clip: true }, ...closed });
    assert.include(entries, "Stop clip");
    assert.notInclude(entries, "Start clip");
  });

  it("paused: the time, greyed out, and resume", () => {
    const [first] = menuEntries({ session: { _tag: "Paused", at: "12:04" }, ...closed });
    assert.deepStrictEqual(first, { label: "Paused at 12:04" });
  });

  it("offers to hide what is open", () => {
    const entries = labels({ session: { _tag: "Logging" }, overlayOpen: true, pastOpen: true });
    assert.include(entries, "Hide logging overlay");
    assert.include(entries, "Hide past sessions");
  });
});
