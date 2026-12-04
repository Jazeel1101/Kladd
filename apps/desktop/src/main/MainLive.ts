import * as NodeServices from "@effect/platform-node/NodeServices";
import { Generic, appAdapters } from "@kladd/adapters";
import {
  AppAdapters,
  Clips,
  LoggingOverlay,
  PeriodicScreenshots,
  Screenshots,
  Sessions,
} from "@kladd/core";
import {
  CodingAgentsAcp,
  IdsLive,
  RedactorPresidio,
  SessionStoreFile,
  StorageConfig,
  SummaryAgentLive,
} from "@kladd/infra";
import { app } from "electron";
import { Layer } from "effect";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ElectronAppLive } from "./app";
import { ClipShortcutLive } from "./clipShortcut";
import { MenuBarLive } from "./menuBar";
import { PillActionsLive } from "./pillActions";
import { PillMenuLive } from "./pillMenu";
import { PlatformLive } from "./platform";
import { RpcServerLive } from "./rpc/server";
import { ScreenshotProtocolLive } from "./screenshotProtocol";
import { ScreenshotShortcutLive } from "./screenshotShortcut";
import { UpdaterLive } from "./updater";
import { InkCanvasLive, OverlayWindowsLive, PillLive } from "./windows";

/**
 * The only place layers are wired together. Read bottom-up:
 * Electron + OS + infra implement core's ports -> core use cases -> RPC server, menu bar + pill.
 */
const StorageConfigLive = Layer.succeed(
  StorageConfig,
  StorageConfig.of({ dataDir: app.getPath("userData"), appVersion: app.getVersion() }),
);

/**
 * The ACP adapters ship in Kladd's `dependencies`, and run on Electron as Node. They are
 * resolved from here, the bundle.
 */
const CodingAgentsLive = CodingAgentsAcp({
  node: process.execPath,
  packageDir: (name) => dirname(fileURLToPath(import.meta.resolve(`${name}/package.json`))),
});

/**
 * The redaction sidecar (packages/infra/redact): shipped in Resources/redact
 * (electron-builder.yml), or straight from its build in dev.
 */
const redactDir = app.isPackaged
  ? join(process.resourcesPath, "redact")
  : join(app.getAppPath(), "../../packages/infra/redact");
const RedactorLive = RedactorPresidio({
  python: join(redactDir, app.isPackaged ? "python" : ".build/python", "bin", "python3"),
  script: join(redactDir, "kladd_redact.py"),
});

const AppAdaptersLive = Layer.succeed(
  AppAdapters,
  AppAdapters.of({ all: appAdapters, fallback: Generic }),
);

/** Ports implemented in this app: they need Electron, which only apps/desktop may import. */
const ElectronPortsLive = InkCanvasLive.pipe(
  Layer.provideMerge(OverlayWindowsLive),
  Layer.provide(ElectronAppLive),
);

const CoreLive = PeriodicScreenshots.layer.pipe(
  Layer.provideMerge(Sessions.layer),
  Layer.provideMerge(Layer.mergeAll(LoggingOverlay.layer, Clips.layer, Screenshots.layer)),
  Layer.provideMerge(SessionStoreFile),
  Layer.provide(SummaryAgentLive.pipe(Layer.provide(CodingAgentsLive))),
  Layer.provide([PlatformLive, IdsLive, AppAdaptersLive, RedactorLive]),
  Layer.provideMerge(ElectronPortsLive),
  // NodeServices also gives PlatformLive its ChildProcessSpawner (the macOS capture helper).
  Layer.provide([StorageConfigLive, NodeServices.layer]),
);

export const MainLive = Layer.mergeAll(
  PillLive,
  MenuBarLive,
  UpdaterLive,
  RpcServerLive,
  ScreenshotShortcutLive,
  ClipShortcutLive,
  ScreenshotProtocolLive,
).pipe(
  Layer.provide(PillMenuLive),
  Layer.provideMerge(PillActionsLive),
  Layer.provideMerge(CoreLive),
);
