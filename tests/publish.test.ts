import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { testEnv, mockFetch, insertPost } from "./helpers.ts";

const dir = testEnv({ FB_PAGE_ID: "fakepage", FB_PAGE_TOKEN: "faketoken" });
const calls = mockFetch();
const { db, getPost } = await import("../src/db.ts");
const { handleAction } = await import("../src/pipeline.ts");
const { publishPost } = await import("../src/publishers/index.ts");

function postWithVideo() {
  const id = insertPost(db, { video_path: `posts/v.mp4` });
  fs.mkdirSync(path.join(dir, "media/posts"), { recursive: true });
  fs.writeFileSync(path.join(dir, "media/posts/v.mp4"), "x");
  return id;
}

test("post 'Chỉ blog' rồi bấm 'Đăng lại phần lỗi' (job publish không có blogOnly) không đăng mạng xã hội", async () => {
  const id = postWithVideo();
  await handleAction(id, "blog_only");
  assert.equal(getPost(id)!.status, "published");
  calls.length = 0;
  await publishPost(getPost(id)!, { blogOnly: false }); // y hệt worker job 'publish' từ /admin/jobs/publish
  assert.deepEqual(calls.filter((c) => c.url.includes("facebook")), []);
});

test("approve vẫn đăng Facebook bình thường", async () => {
  const id = postWithVideo();
  calls.length = 0;
  await handleAction(id, "approve");
  assert.ok(calls.some((c) => c.url.includes("/feed")));
  const ok = db.prepare("SELECT platform FROM publications WHERE post_id = ? AND status = 'ok'").all(id) as { platform: string }[];
  assert.deepEqual(ok.map((r) => r.platform).sort(), ["blog", "facebook", "facebook_reel"]);
});

test("bấm Đăng rồi Bỏ liên tiếp: post đã đăng không bị chuyển 'rejected'", async () => {
  const id = postWithVideo();
  await handleAction(id, "blog_only");
  await assert.rejects(handleAction(id, "reject"), /đã đăng/);
  assert.equal(getPost(id)!.status, "published");
});

test("recoverInterrupted: post 'draft' mồ côi -> failed, post khác giữ nguyên", async () => {
  const { recoverInterrupted } = await import("../src/pipeline.ts");
  const draft = insertPost(db, { status: "draft" });
  const review = insertPost(db, { status: "review" });
  assert.equal(recoverInterrupted(), 1);
  assert.equal(getPost(draft)!.status, "failed");
  assert.match(getPost(draft)!.error!, /gián đoạn/);
  assert.equal(getPost(review)!.status, "review");
});
