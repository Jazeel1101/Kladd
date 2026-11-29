import type { InkFrame } from "@kladd/domain";
import { Context, type Effect, type Stream } from "effect";

/**
 * Port: draws a clip's strokes (GLOSSARY: "strek") over the main display, where the clip's video
 * records them, for platforms whose ClipCapture can't draw them itself (Linux; macOS's helper
 * does). Implemented in apps/desktop (the ink window). Test double: InkCanvasTest in ../testing.
 */
export class InkCanvas extends Context.Service<
  InkCanvas,
  {
    /** Shows `frame`, without taking focus or clicks; hides the canvas while it draws nothing. */
    readonly draw: (frame: InkFrame) => Effect.Effect<void>;
    /** What it draws now, then every change: what the ink window's UI draws. */
    readonly frames: Stream.Stream<InkFrame>;
  }
>()("kladd/core/InkCanvas") {}
