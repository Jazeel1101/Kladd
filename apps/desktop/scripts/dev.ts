/**
 * Dev loop for the Electron side: rebuild main + preload on change and restart Electron.
 * The UI dev server runs in apps/ui; start both with `pnpm dev` from the repo root.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";

const uiUrl = "http://localhost:5173/";
let electron: ChildProcess | undefined;
let restartTimer: NodeJS.Timeout | undefined;

const startElectron = () => {
  // On Linux the overlays run under XWayland (docs/internals/linux.md). Chromium picks its
  // platform before main runs, so app.commandLine is too late for this switch.
  const args = process.platform === "linux" ? [".", "--ozone-platform=x11"] : ["."];
  const child = spawn("electron", args, {
    stdio: "inherit",
    env: { ...process.env, KLADD_UI_URL: uiUrl },
  });
  child.on("exit", (code, signal) => {
    // Quitting the app (not a restart) ends the dev session.
    if (signal === null && child === electron) process.exit(code ?? 0);
  });
  electron = child;
};

const restart = () => {
  clearTimeout(restartTimer);
  restartTimer = setTimeout(() => {
    // The preload's build can finish while main's, which empties dist/main first, still runs.
    if (!existsSync("dist/main/index.mjs")) return restart();
    electron?.kill();
    startElectron();
  }, 200);
};

// The macOS screen capture helper (packages/platform-darwin/native). Incremental after the first build.
if (process.platform === "darwin") {
  const swift = spawnSync("vp", ["run", "@kladd/platform-darwin#build:native"], {
    stdio: "inherit",
  });
  if (swift.status !== 0) process.exit(swift.status ?? 1);
}

// The redaction sidecar (packages/infra/redact): a no-op once built, until its requirements change.
const redact = spawnSync("vp", ["run", "@kladd/infra#build:redact"], { stdio: "inherit" });
if (redact.status !== 0) process.exit(redact.status ?? 1);

// `vp` starts the watcher as its own child, so killing `vp` alone would leave the watcher running.
// In its own process group, the whole group can be stopped: on any exit of this script, including
// Ctrl+C, which no longer reaches a detached group by itself.
const pack = spawn("vp", ["pack", "--watch"], {
  stdio: ["ignore", "pipe", "inherit"],
  detached: true,
});
const stopPack = () => {
  try {
    if (pack.pid !== undefined) process.kill(-pack.pid, "SIGTERM");
  } catch {
    // Already gone.
  }
};
process.on("exit", () => {
  stopPack();
  electron?.kill();
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => process.exit(130));
}
pack.stdout?.on("data", (chunk: Buffer) => {
  process.stdout.write(chunk);
  if (/Build complete|Rebuilt in/.test(chunk.toString())) restart();
});
