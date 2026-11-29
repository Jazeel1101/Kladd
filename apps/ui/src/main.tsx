import { RegistryProvider } from "@effect/atom-react";
import { WindowKind } from "@kladd/domain";
import { Schema } from "effect";
import { StrictMode, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { ExpandedView } from "./expanded/ExpandedView";
import { InkCanvas } from "./ink/InkCanvas";
import { LoggingOverlay } from "./logging/LoggingOverlay";
import { RecordingPill } from "./pill/RecordingPill";
import { ScreenshotFlight } from "./screenshot/ScreenshotFlight";
import { Settings } from "./settings/Settings";
import "./styles.css";

/** What each window shows. Main opens a window on index.html with its WindowKind as the hash (#pill). */
const windows: Record<WindowKind, ComponentType> = {
  pill: RecordingPill,
  logging: LoggingOverlay,
  expanded: ExpandedView,
  settings: Settings,
  flight: ScreenshotFlight,
  ink: InkCanvas,
};

const kind = window.location.hash.slice(1);
const root = document.getElementById("root");
if (root !== null && Schema.is(WindowKind)(kind)) {
  const Window = windows[kind];
  createRoot(root).render(
    <StrictMode>
      <RegistryProvider>
        <Window />
      </RegistryProvider>
    </StrictMode>,
  );
}
