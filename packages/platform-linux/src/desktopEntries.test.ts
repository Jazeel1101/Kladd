import { assert, describe, it } from "vite-plus/test";
import { applicationDirs, nameFor, parseDesktopEntry } from "./desktopEntries";

// As the Notion desktop package installs it: the window class differs from the file name.
const notion = parseDesktopEntry(
  "com.notion.app.desktop.notion",
  [
    "[Desktop Entry]",
    "StartupWMClass=notion",
    "Name=Notion",
    "Name[nb]=Notion (norsk)",
    "Exec=notion-desktop %U",
    "",
    "[Desktop Action new-window]",
    "Name=New Window",
  ].join("\n"),
);

describe("desktop entries", () => {
  it("reads the untranslated Name and StartupWMClass of the [Desktop Entry] group", () => {
    assert.deepStrictEqual(notion, {
      id: "com.notion.app.desktop.notion",
      name: "Notion",
      wmClass: "notion",
    });
  });

  it("names a window class by StartupWMClass, then file name, then its last part", () => {
    const t3 = parseDesktopEntry("com.t3tools.T3Code", "[Desktop Entry]\nName=T3 Code (Beta)");
    const foot = parseDesktopEntry("org.codeberg.dnkl.foot", "[Desktop Entry]\nName=Foot");
    const entries = [notion, t3, foot];
    assert.strictEqual(nameFor(entries, "notion"), "Notion");
    assert.strictEqual(nameFor(entries, "com.t3tools.T3Code"), "T3 Code (Beta)");
    assert.strictEqual(nameFor(entries, "foot"), "Foot");
    assert.strictEqual(nameFor(entries, "unknown-app"), "unknown-app");
  });

  it("looks in the XDG data folders, the user's first", () => {
    assert.deepStrictEqual(applicationDirs({ HOME: "/home/s", XDG_DATA_DIRS: "/a:/b" }), [
      "/home/s/.local/share/applications",
      "/a/applications",
      "/b/applications",
    ]);
  });
});
