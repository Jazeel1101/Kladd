import type { OcrWord, Redaction, RedactionFailed } from "@kladd/domain";
import { Context, type Effect } from "effect";

/**
 * Port: finds the sensitive text in a screenshot (names, contact details, ID numbers, keys) with
 * Microsoft Presidio, on the device. Implemented in packages/infra (RedactorPresidio).
 * Test double: RedactorTest in ../testing.
 */
export class Redactor extends Context.Service<
  Redactor,
  {
    /**
     * Writes the PNG at `image` to `out` with a black box over every word of `words` in a
     * sensitive span, and returns the text with each span replaced by `<ENTITY>`.
     */
    readonly redact: (
      image: string,
      words: ReadonlyArray<OcrWord>,
      out: string,
    ) => Effect.Effect<Redaction, RedactionFailed>;
  }
>()("kladd/core/Redactor") {}
