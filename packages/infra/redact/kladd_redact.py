"""Redacts a periodic screenshot with Microsoft Presidio (docs/internals/redaction.md).

Reads one JSON object from stdin, {"image", "out", "words": [{"text", "line", "x", "y", "width",
"height"}]}, the screenshot's OCR words in pixels and in reading order. Writes the screenshot with
a black box over every word of a sensitive span to `out`, and prints {"text", "entities"}: the OCR
text, one OCR line per line, with each span replaced by <ENTITY>, and the entity types it found.
Runs offline: nothing it loads may reach the network.
"""

import json
import sys

import tldextract

# Presidio validates e-mail addresses with tldextract, which downloads the public suffix list
# unless told to use the snapshot it ships with.
tldextract.extract = tldextract.TLDExtract(suffix_list_urls=())

from PIL import Image, ImageDraw  # noqa: E402
from presidio_analyzer import (  # noqa: E402
    AnalyzerEngine,
    Pattern,
    PatternRecognizer,
    RecognizerRegistry,
)
from presidio_analyzer.nlp_engine import NlpEngineProvider  # noqa: E402
from presidio_analyzer.predefined_recognizers import (  # noqa: E402
    PhoneRecognizer,
    SpacyRecognizer,
)

# Names, contact details, IDs, money and secrets. Not places, organisations, dates or URLs: the
# summary needs those to tell what the student worked on.
ENTITIES = [
    "PERSON",
    "EMAIL_ADDRESS",
    "PHONE_NUMBER",
    "CREDIT_CARD",
    "IBAN_CODE",
    "IP_ADDRESS",
    "CRYPTO",
    "US_SSN",
    "NO_FODSELSNUMMER",
    "SECRET",
]
SCORE_THRESHOLD = 0.35
# Pixels around each blacked-out word, so no edge of a glyph shows.
PAD = 2


class FodselsnummerRecognizer(PatternRecognizer):
    """A Norwegian national identity number: 11 digits whose two check digits hold."""

    def __init__(self, supported_language: str) -> None:
        super().__init__(
            supported_entity="NO_FODSELSNUMMER",
            supported_language=supported_language,
            patterns=[Pattern("fodselsnummer", r"\b\d{6}\s?\d{5}\b", 0.3)],
        )

    def validate_result(self, pattern_text: str) -> bool:
        digits = [int(c) for c in pattern_text if c.isdigit()]
        k1 = 11 - sum(w * d for w, d in zip([3, 7, 6, 1, 8, 9, 4, 5, 2], digits)) % 11
        k2 = 11 - sum(w * d for w, d in zip([5, 4, 3, 2, 7, 6, 5, 4, 3, 2], digits)) % 11
        k1, k2 = k1 % 11, k2 % 11
        return k1 != 10 and k2 != 10 and digits[9] == k1 and digits[10] == k2


SECRET_PATTERNS = [
    Pattern("github", r"\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{22,})\b", 0.9),
    Pattern("llm-key", r"\bsk-(?:ant-|proj-)?[A-Za-z0-9_\-]{20,}", 0.9),
    Pattern("aws", r"\bAKIA[0-9A-Z]{16}\b", 0.9),
    # A secret access key is 40 random characters: found only by its label.
    Pattern("aws-secret", r"(?<=aws_secret_access_key)\s*[=:]\s*[A-Za-z0-9/+=]{40}", 0.9),
    # A key can end in "-", after which \b never matches.
    Pattern("google", r"\bAIza[0-9A-Za-z_\-]{35}(?![0-9A-Za-z_\-])", 0.9),
    Pattern("slack", r"\bxox[abprs]-[A-Za-z0-9-]{10,}", 0.9),
    # The whole block: to its END line, or to the end of the text when that is off screen.
    Pattern(
        "private-key",
        # OCR can read the dashes short and space them off: "----- BEGIN".
        r"-{3,}\s*BEGIN[A-Z ]*PRIVATE\s*KEY\s*-{3,}.*?(?:-{3,}\s*END[A-Z ]*PRIVATE\s*KEY\s*-{3,}|\Z)",
        0.9,
    ),
    Pattern("bearer", r"\bBearer\s+[A-Za-z0-9._\-]{20,}", 0.8),
]


def analyzer() -> AnalyzerEngine:
    """English and Norwegian (Bokmål) names from spaCy's small models; patterns for the rest."""
    nlp = NlpEngineProvider(
        nlp_configuration={
            "nlp_engine_name": "spacy",
            "models": [
                {"lang_code": "en", "model_name": "en_core_web_sm"},
                {"lang_code": "nb", "model_name": "nb_core_news_sm"},
            ],
            "ner_model_configuration": {
                "model_to_presidio_entity_mapping": {"PERSON": "PERSON", "PER": "PERSON"},
                "low_confidence_score_multiplier": 0.4,
                "low_score_entity_names": [],
            },
        }
    ).create_engine()
    registry = RecognizerRegistry(supported_languages=["en", "nb"])
    registry.load_predefined_recognizers(languages=["en"], nlp_engine=nlp)
    # Norwegian numbers too, which the default regions leave out.
    registry.remove_recognizer("PhoneRecognizer")
    registry.add_recognizer(
        PhoneRecognizer(supported_regions=("NO", "SE", "DK", "GB", "US", "DE"))
    )
    registry.add_recognizer(FodselsnummerRecognizer("en"))
    registry.add_recognizer(
        PatternRecognizer(supported_entity="SECRET", patterns=SECRET_PATTERNS)
    )
    registry.add_recognizer(
        SpacyRecognizer(supported_language="nb", supported_entities=["PERSON"])
    )
    return AnalyzerEngine(registry=registry, nlp_engine=nlp, supported_languages=["en", "nb"])


def people(text: str, english: list, norwegian: list) -> list:
    """Names either model found as two words or more, or as one word both found. The small models
    each call some single tool names people ("React", "Docker"), but seldom the same one."""
    spans = {(r.start, r.end) for r in english} & {(r.start, r.end) for r in norwegian}
    return [
        r
        for r in english + norwegian
        if len(text[r.start : r.end].split()) > 1 or (r.start, r.end) in spans
    ]


def main() -> None:
    request = json.load(sys.stdin)
    words = request["words"]

    # The text Presidio reads, and where each word is in it.
    lines: dict[int, list[int]] = {}
    for i, word in enumerate(words):
        lines.setdefault(word["line"], []).append(i)
    text = ""
    ranges: list[tuple[int, int]] = [(0, 0)] * len(words)
    for n, indices in enumerate(lines.values()):
        if n > 0:
            text += "\n"
        for k, i in enumerate(indices):
            if k > 0:
                text += " "
            ranges[i] = (len(text), len(text) + len(words[i]["text"]))
            text += words[i]["text"]

    engine = analyzer()
    # Patterns are language-free, so English runs them; Norwegian adds its own names.
    english = engine.analyze(
        text=text, language="en", entities=ENTITIES, score_threshold=SCORE_THRESHOLD
    )
    norwegian = engine.analyze(
        text=text, language="nb", entities=["PERSON"], score_threshold=SCORE_THRESHOLD
    )
    found = [r for r in english if r.entity_type != "PERSON"] + people(
        text,
        [r for r in english if r.entity_type == "PERSON"],
        norwegian,
    )

    # Overlapping spans merge, keeping the first type.
    spans: list[list] = []
    for result in sorted(found, key=lambda r: (r.start, -r.end)):
        if spans and result.start < spans[-1][1]:
            spans[-1][1] = max(spans[-1][1], result.end)
        else:
            spans.append([result.start, result.end, result.entity_type])

    image = Image.open(request["image"]).convert("RGB")
    draw = ImageDraw.Draw(image)
    for (start, end), word in zip(ranges, words):
        if any(start < s_end and s_start < end for s_start, s_end, _ in spans):
            x, y = word["x"], word["y"]
            draw.rectangle(
                [x - PAD, y - PAD, x + word["width"] + PAD, y + word["height"] + PAD],
                fill="black",
            )
    image.save(request["out"], format="PNG")

    for start, end, entity in reversed(spans):
        text = f"{text[:start]}<{entity}>{text[end:]}"
    json.dump({"text": text, "entities": sorted({s[2] for s in spans})}, sys.stdout)


if __name__ == "__main__":
    main()
