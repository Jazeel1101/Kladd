import { basename, join } from "node:path";
import { Effect, FileSystem } from "effect";

/** What a `.desktop` file says about its app. */
export interface DesktopEntry {
  /** The file name without `.desktop`, such as "com.notion.app". */
  readonly id: string;
  readonly name: string | null;
  /** The window class its windows have, when it differs from the id. */
  readonly wmClass: string | null;
}

/** The `[Desktop Entry]` group's untranslated Name and StartupWMClass. */
export const parseDesktopEntry = (id: string, text: string): DesktopEntry => {
  let group = "";
  let name: string | null = null;
  let wmClass: string | null = null;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("[")) group = line;
    else if (group === "[Desktop Entry]") {
      if (line.startsWith("Name=") && name === null) name = line.slice(5).trim() || null;
      if (line.startsWith("StartupWMClass=")) wmClass = line.slice(15).trim() || null;
    }
  }
  return { id, name, wmClass };
};

/** The readable name for a window class: the entry whose StartupWMClass or id matches, ignoring case. */
export const nameFor = (entries: ReadonlyArray<DesktopEntry>, windowClass: string): string => {
  const wanted = windowClass.toLowerCase();
  const found =
    entries.find((e) => e.wmClass?.toLowerCase() === wanted) ??
    entries.find((e) => e.id.toLowerCase() === wanted) ??
    entries.find((e) => e.id.toLowerCase().split(".").at(-1) === wanted);
  return found?.name ?? windowClass;
};

/** The XDG application folders, most specific first. */
export const applicationDirs = (env: NodeJS.ProcessEnv): ReadonlyArray<string> => {
  const home = env["HOME"] ?? "";
  const dataHome = env["XDG_DATA_HOME"] || join(home, ".local/share");
  const dataDirs = (env["XDG_DATA_DIRS"] || "/usr/local/share:/usr/share").split(":");
  return [dataHome, ...dataDirs]
    .filter((dir) => dir !== "")
    .map((dir) => join(dir, "applications"));
};

/** Every `.desktop` entry in the XDG application folders. Unreadable folders and files are skipped. */
export const loadDesktopEntries = Effect.fn("desktopEntries.load")(function* (
  env: NodeJS.ProcessEnv,
) {
  const fs = yield* FileSystem.FileSystem;
  const entries: Array<DesktopEntry> = [];
  for (const dir of applicationDirs(env)) {
    const files = yield* fs.readDirectory(dir).pipe(Effect.orElseSucceed(() => []));
    for (const file of files.filter((f) => f.endsWith(".desktop"))) {
      const text = yield* fs.readFileString(join(dir, file)).pipe(Effect.orElseSucceed(() => null));
      if (text !== null) entries.push(parseDesktopEntry(basename(file, ".desktop"), text));
    }
  }
  return entries;
});
