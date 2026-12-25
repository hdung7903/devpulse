import { test, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { testEnv, mockFetch } from "./helpers.ts";

const dir = testEnv({ TELEGRAM_BOT_TOKEN: "fake", TELEGRAM_ADMIN_CHAT_ID: "1" });
mockFetch({ telegramFail: true });

// Thay các bước nặng (mạng, chromium, TTS, ffmpeg) bằng stub.
mock.module("../src/sources/index.ts", { namedExports: { collect: async () => 0 } });
mock.module("../src/sources/enrich.ts", { namedExports: { enrich: async () => ({}) } });
mock.module("../src/media/screenshot.ts", { namedExports: { captureCover: async () => null } });
mock.module("../src/media/video.ts", {
  namedExports: {
    renderVideo: async (_p: unknown, o: { outDir: string }) => {
      const f = path.join(o.outDir, "video.mp4");
      fs.writeFileSync(f, "x");
      return f;
    },
  },
});

const { db, getPost } = await import("../src/db.ts");
const { runGenerate } = await import("../src/pipeline.ts");

test("Telegram lỗi khi gửi duyệt: post đã render vẫn ở 'review'", async () => {
  db.prepare("INSERT INTO items(source, kind, external_id, url, title) VALUES ('github','repo','gh:a/b','https://github.com/a/b','a/b')").run();
  const ids = await runGenerate({ limit: 1 });
  assert.equal(ids.length, 1);
  const p = getPost(ids[0])!;
  assert.equal(p.status, "review", `status=${p.status} error=${p.error}`);
  assert.equal(p.video_path, `posts/${p.id}/video.mp4`);
  assert.ok(dir);
});
