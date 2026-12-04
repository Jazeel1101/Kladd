import Foundation
import ImageIO
import Vision

/// `ocr --image <file.png>`: the image's words as one JSON array of {text, line, x, y, width,
/// height}, boxes in pixels from the top-left corner, for a periodic screenshot's redaction
/// (TextRecognizerDarwin). A word is a run of non-space characters, so an e-mail address stays one.
/// Needs no permission.
func runOcr(_ args: [String]) {
  guard let path = option("--image", in: args) else {
    fail("usage: kladd-capture ocr --image <file.png>", code: exitUsage)
  }
  guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
    let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
  else { fail("could not read \(path)") }
  guard let lines = recognizeLines(image) else { fail("OCR failed") }
  let width = Double(image.width)
  let height = Double(image.height)
  var words: [[String: Any]] = []
  for (line, observation) in lines.enumerated() {
    guard let candidate = observation.topCandidates(1).first else { continue }
    let text = candidate.string
    var index = text.startIndex
    while let start = text[index...].firstIndex(where: { !$0.isWhitespace }) {
      let end = text[start...].firstIndex(where: \.isWhitespace) ?? text.endIndex
      // Vision's boxes are normalized, from the bottom-left corner.
      let box = (try? candidate.boundingBox(for: start..<end))?.boundingBox ?? observation.boundingBox
      words.append([
        "text": String(text[start..<end]), "line": line,
        "x": box.minX * width, "y": (1 - box.maxY) * height,
        "width": box.width * width, "height": box.height * height,
      ])
      index = end
    }
  }
  guard let json = try? JSONSerialization.data(withJSONObject: words) else { fail("could not encode the words") }
  say(String(decoding: json, as: UTF8.self))
  exit(0)
}
