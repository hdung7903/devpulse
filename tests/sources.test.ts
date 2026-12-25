import { test } from "node:test";
import assert from "node:assert/strict";
import { testEnv } from "./helpers.ts";

testEnv();
const { githubRepoOf } = await import("../src/sources/index.ts");

test("githubRepoOf: các biến thể URL repo từ HN cùng ra một owner/repo (dedup với GitHub Trending)", () => {
  for (const u of [
    "https://github.com/NVIDIA/NOCA",
    "https://github.com/NVIDIA/NOCA/",
    "https://github.com/NVIDIA/NOCA#readme",
    "https://github.com/NVIDIA/NOCA?tab=readme-ov-file",
    "http://github.com/NVIDIA/NOCA",
    "https://www.github.com/NVIDIA/NOCA",
    "https://github.com/NVIDIA/NOCA.git",
  ]) assert.equal(githubRepoOf(u), "NVIDIA/NOCA", u);
});

test("githubRepoOf: không phải trang repo -> null", () => {
  for (const u of ["https://github.com/NVIDIA", "https://github.com/NVIDIA/NOCA/tree/main/docs", "https://gist.github.com/a/b", "https://example.com/a/b", "not a url"])
    assert.equal(githubRepoOf(u), null, u);
});
