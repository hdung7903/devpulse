import { test } from "node:test";
import assert from "node:assert/strict";
import { testEnv } from "./helpers.ts";

testEnv();
const { buildAss, wrap } = await import("../src/media/video.ts");

const dialogueText = (ass: string) =>
  ass.split("\n").filter((l) => l.startsWith("Dialogue:")).map((l) => l.replace(/^.*?\\fad\(80,60\)\}/, ""));

test("phụ đề: backslash trong câu không thành lệnh ASS (\\n, \\N), {} bị bỏ", () => {
  const [line] = dialogueText(buildAss([{ text: "C:\\new {x}", start: 0, end: 1 }]));
  assert.equal(line, "C:\\\u200Bnew x");
  assert.doesNotMatch(line, /\\[nNh]/);
});

test("phụ đề: dòng chỉ được ngắt bởi \\N do mình chèn", () => {
  const [line] = dialogueText(buildAss([{ text: "một hai ba bốn năm sáu bảy tám chín mười mười một", start: 0, end: 2 }]));
  assert.equal(line.split("\\N").length, 2);
});

test("wrap: từ dài hơn 1 dòng bị cắt, không tràn khung; emoji không bị cắt đôi", () => {
  const lines = wrap("Supercalifragilisticexpialidocious-extraordinarily-long-identifier là repo 🚀🚀", 30);
  assert.ok(lines.every((l) => [...l].length <= 30), JSON.stringify(lines));
  assert.ok(!lines.join("").includes("\uFFFD"));
  assert.equal(lines.join(" ").replace(/ /g, ""), "Supercalifragilisticexpialidocious-extraordinarily-long-identifierlàrepo🚀🚀");
});
