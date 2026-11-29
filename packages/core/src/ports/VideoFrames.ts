import type { VideoFrameFailed } from "@kladd/domain";
import { Context, type Effect } from "effect";

/**
 * Port: reads a clip's media files: one frame of a video as a JPEG, so the summary agent can look
 * at a moment of a clip, and how long a video or sound file plays, so a clip cut off by a crash
 * gets its stop time. Implemented per OS in packages/platform-<os>. Test double: VideoFramesTest
 * in ../testing.
 */
export class VideoFrames extends Context.Service<
  VideoFrames,
  {
    /** Writes the frame of `video` at `t` seconds to `out`, making its folder if needed. */
    readonly frameAt: (
      video: string,
      t: number,
      out: string,
    ) => Effect.Effect<void, VideoFrameFailed>;
    /**
     * How many seconds `media`, a video or sound file, plays; for a file cut off by a crash, up to
     * where it was cut off. Fails if it doesn't play.
     */
    readonly duration: (media: string) => Effect.Effect<number, VideoFrameFailed>;
  }
>()("kladd/core/VideoFrames") {}
