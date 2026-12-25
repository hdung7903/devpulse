import fs from "node:fs";
import path from "node:path";
import { config, enabled } from "../config.js";
import { db, type Post } from "../db.js";
import { log } from "../log.js";
import { postLink, postReel } from "./facebook.js";
import { uploadShort } from "./youtube.js";
import { postTikTok } from "./tiktok.js";

export { oauthRoutes } from "./oauth.js"; // mount tại /auth

type Result = { id: string | null; url: string | null };

const upsert = db.prepare(
  `INSERT INTO publications(post_id, platform, status, external_id, url, error)
   VALUES (@post_id, @platform, @status, @external_id, @url, @error)
   ON CONFLICT(post_id, platform) DO UPDATE SET status = excluded.status, external_id = excluded.external_id,
     url = excluded.url, error = excluded.error, created_at = datetime('now')`,
);

const isDone = (postId: number, platform: string) =>
  !!db.prepare("SELECT 1 FROM publications WHERE post_id = ? AND platform = ? AND status = 'ok'").get(postId, platform);

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

export const blogUrl = (post: Pick<Post, "slug">) => `${config.PUBLIC_URL}/p/${post.slug}`;

function videoAbs(post: Post): string {
  if (!post.video_path) throw new Error("Post chưa có video");
  const p = path.resolve(config.MEDIA_DIR, post.video_path);
  if (!fs.existsSync(p)) throw new Error(`Không thấy file video: ${post.video_path}`);
  return p;
}

// Dòng đánh dấu "admin đã chọn Chỉ blog" – để lần đăng lại (job publish) không đẩy lên mạng xã hội.
const BLOG_ONLY = "social";
const isBlogOnly = (postId: number) =>
  !!db.prepare("SELECT 1 FROM publications WHERE post_id = ? AND platform = ? AND status = 'skipped'").get(postId, BLOG_ONLY);

/** Đăng một post lên blog (+ các nền tảng đã bật). Idempotent: chỉ làm phần chưa 'ok'. */
export async function publishPost(post: Post, opts: { blogOnly?: boolean } = {}): Promise<void> {
  const url = blogUrl(post);
  upsert.run({ post_id: post.id, platform: "blog", status: "ok", external_id: post.slug, url, error: null });
  if (opts.blogOnly) {
    upsert.run({ post_id: post.id, platform: BLOG_ONLY, status: "skipped", external_id: null, url: null, error: "Chỉ blog" });
    return;
  }
  if (isBlogOnly(post.id)) return;

  const tags: string[] = JSON.parse(post.tags || "[]");
  const hashtags = tags.map((t) => "#" + t.replace(/[^\p{L}\p{N}_]/gu, "")).filter((t) => t.length > 1);
  const caption = `${post.social_caption}\n\n👉 Đọc chi tiết: ${url}`;

  const tasks: { platform: string; on: boolean; run: () => Promise<Result> }[] = [
    { platform: "facebook", on: enabled.facebook, run: () => postLink(caption, url) },
    { platform: "facebook_reel", on: enabled.facebook, run: () => postReel(videoAbs(post), caption) },
    {
      platform: "youtube",
      on: enabled.youtube,
      run: () =>
        uploadShort(videoAbs(post), {
          title: post.title,
          description: clip(`${caption}\n\n${hashtags.join(" ")}`, 4900),
          tags,
        }),
    },
    {
      platform: "tiktok",
      on: enabled.tiktok,
      run: () => postTikTok(videoAbs(post), clip(`${post.social_caption}\n\n${hashtags.join(" ")}`, 2200)),
    },
  ];

  let attempted = 0;
  const errors: string[] = [];
  for (const t of tasks.filter((t) => t.on)) {
    if (isDone(post.id, t.platform)) continue;
    attempted++;
    try {
      const r = await t.run();
      upsert.run({ post_id: post.id, platform: t.platform, status: "ok", external_id: r.id, url: r.url, error: null });
      log.info(`Đăng ${t.platform} OK: post ${post.id} ${r.url ?? ""}`);
    } catch (e) {
      const msg = (e as Error).message;
      errors.push(`${t.platform}: ${msg}`);
      upsert.run({ post_id: post.id, platform: t.platform, status: "failed", external_id: null, url: null, error: msg });
      log.error(`Đăng ${t.platform} lỗi: post ${post.id}: ${msg}`);
    }
  }
  if (attempted > 0 && errors.length === attempted) {
    throw new Error(`Tất cả nền tảng lỗi: ${errors.join(" | ")}`);
  }
}
