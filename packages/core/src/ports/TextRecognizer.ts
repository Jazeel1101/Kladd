import type { OcrWord, TextRecognitionFailed } from "@kladd/domain";
import { Context, type Effect } from "effect";

/**
 * Port: OCR of a screenshot, on the device: Vision on macOS, tesseract on Linux. Implemented per OS
 * in packages/platform-<os>. Test double: TextRecognizerTest in ../testing.
 */
export class TextRecognizer extends Context.Service<
  TextRecognizer,
  {
    /** The words in the PNG at `image`, in reading order; none when it holds no text. */
    readonly recognize: (
      image: string,
    ) => Effect.Effect<ReadonlyArray<OcrWord>, TextRecognitionFailed>;
  }
>()("kladd/core/TextRecognizer") {}
