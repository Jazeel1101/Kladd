import { assert, describe, it } from "vite-plus/test";
import { parseTesseractTsv } from "./TextRecognizerLinux";

const header =
  "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";

describe("parseTesseractTsv", () => {
  it("keeps the words, numbering lines by block, paragraph and line", () => {
    const tsv = [
      header,
      "1\t1\t0\t0\t0\t0\t0\t0\t1400\t400\t-1\t",
      "4\t1\t1\t1\t1\t0\t23\t27\t742\t26\t-1\t",
      "5\t1\t1\t1\t1\t1\t23\t27\t120\t26\t96\tMeeting",
      "5\t1\t1\t1\t1\t2\t150\t27\t80\t26\t95\tnotes",
      "5\t1\t1\t1\t2\t1\t23\t107\t60\t26\t96\tMail",
      "5\t1\t2\t1\t1\t1\t23\t187\t60\t26\t96\t ",
      "5\t1\t2\t1\t1\t2\t90\t187\t300\t26\t91\tkari@example.com",
    ].join("\n");
    assert.deepStrictEqual(parseTesseractTsv(tsv), [
      { text: "Meeting", line: 0, x: 23, y: 27, width: 120, height: 26 },
      { text: "notes", line: 0, x: 150, y: 27, width: 80, height: 26 },
      { text: "Mail", line: 1, x: 23, y: 107, width: 60, height: 26 },
      { text: "kari@example.com", line: 2, x: 90, y: 187, width: 300, height: 26 },
    ]);
  });

  it("reads nothing from an image with no text", () => {
    assert.deepStrictEqual(
      parseTesseractTsv(`${header}\n1\t1\t0\t0\t0\t0\t0\t0\t10\t10\t-1\t`),
      [],
    );
  });
});
