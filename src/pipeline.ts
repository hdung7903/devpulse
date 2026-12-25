import fs from "node:fs";
import path from "node:path";
import { config, enabled } from "./config.js";
import { db, getPost, setPostStatus, type Item, type Post } from "./db.js";
import { log } from "./log.js";
import { collect } from "./sources/index.js";
import { enrich } from "./sources/enrich.js";
import { scoreItems, writePost, slugify } from "./ai/writer.js";
import { captureCover } from "./media/screenshot.js";
import { renderVideo } from "./media/video.js";
import { publishPost } from "./publishers/index.js";
import { notify, sendForReview } from "./bot/telegram.js";

export type Action = "approve" | "blog_only" | "reject";

const safeNotify = async (text: string) => {
  try {
    await notify(text);
  } catch (e) {
    log.warn(`notify lỗi: ${(e as Error).message}`);
  }
};

const rel = (abs: string | null) => (abs ? path.relative(config.MEDIA_DIR, abs).split(path.sep).join("/") : null);

function uniqueSlug(base: string): string {
  const exists = db.prepare("SELECT 1 FROM posts WHERE slug = ?");
  let slug = slugify(base);
  for (let i = 2; exists.get(slug); i++) slug = `${slugify(base, 64)}-${i}`;
  return slug;
}

/** Chọn top N, ưu tiên ~2/3 repo, 1/3 news; thiếu loại nào thì bù bằng loại kia. */
function pickBalanced(items: Item[], limit: number): Item[] {
  const sorted = [...items].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const repos = sorted.filter((i) => i.kind === "repo");
  const news = sorted.filter((i) => i.kind === "news");
  const wantRepo = Math.min(repos.length, Math.ceil((limit * 2) / 3));
  const wantNews = Math.min(news.length, limit - wantRepo);
  const picked = [...repos.slice(0, wantRepo), ...news.slice(0, wantNews)];
  for (const it of sorted) {
    if (picked.length >= limit) break;
    if (!picked.includes(it)) picked.push(it);
  }
  return picked.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}

async function processItem(item: Item): Promise<number | null> {
  let postId: number | null = null;
  try {
    const ctx = await enrich(item);
    const draft = await writePost(item, ctx);
    const slug = uniqueSlug(draft.slug || draft.title);
    postId = Number(
      db
        .prepare(
          `INSERT INTO posts(item_id, slug, kind, title, excerpt, body_md, tags, source_url,
             social_caption, video_script, self_hostable, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft')`,
        )
        .run(
          item.id,
          slug,
          item.kind,
          draft.title,
          draft.excerpt,
          draft.bodyMd,
          JSON.stringify(draft.tags),
          item.url,
          draft.socialCaption,
          JSON.stringify(draft.videoScript),
          draft.selfHostable ? 1 : 0,
        ).lastInsertRowid,
    );
    db.prepare("UPDATE items SET status = 'picked' WHERE id = ?").run(item.id);

    const dir = path.join(config.MEDIA_DIR, "posts", String(postId));
    fs.mkdirSync(dir, { recursive: true });

    const coverAbs = await captureCover(
      { kind: item.kind, source_url: item.url, title: draft.title },
      ctx.ogImage,
      path.join(dir, "cover.png"),
    );
    db.prepare("UPDATE posts SET cover_path = ? WHERE id = ?").run(rel(coverAbs), postId);

    const post = getPost(postId)!;
    const videoAbs = await renderVideo(post, { coverPath: coverAbs, outDir: dir });
    db.prepare("UPDATE posts SET video_path = ?, status = 'review', error = NULL WHERE id = ?").run(rel(videoAbs), postId);
    log.info(`Post #${postId} "${draft.title}" sẵn sàng duyệt`);

    if (config.AUTO_APPROVE) {
      await handleAction(postId, "approve");
    } else if (enabled.telegram) {
      // Video đã xong: lỗi gửi Telegram không được biến post thành 'failed' – vẫn duyệt được ở /admin.
      try {
        await sendForReview(getPost(postId)!);
      } catch (e) {
        log.warn(`Gửi duyệt Telegram post #${postId} lỗi: ${(e as Error).message}`);
        await safeNotify(`⚠️ Post #${postId} "${draft.title}" sẵn sàng duyệt nhưng gửi Telegram lỗi – duyệt tại /admin`);
      }
    }
    return postId;
  } catch (e) {
    const msg = (e as Error).message ?? String(e);
    log.error(`Xử lý item #${item.id} (${item.url}) lỗi: ${msg}`);
    if (postId) setPostStatus(postId, "failed", msg);
    else db.prepare("UPDATE items SET status = 'skipped' WHERE id = ?").run(item.id);
    await safeNotify(`❌ Lỗi tạo bài từ ${item.url}\n${msg}`);
    return postId;
  }
}

/**
 * Gọi lúc worker khởi động: post còn 'draft' là do tiến trình chết giữa lúc tạo (render/TTS),
 * không ai xử lý tiếp nữa (item đã 'picked'). Đánh dấu failed để hiện lỗi trên /admin thay vì kẹt im lặng.
 */
export function recoverInterrupted(): number {
  return db
    .prepare("UPDATE posts SET status = 'failed', error = 'Bị gián đoạn khi đang tạo (worker khởi động lại)' WHERE status = 'draft'")
    .run().changes;
}

export async function runGenerate(opts: { limit?: number } = {}): Promise<number[]> {
  const limit = opts.limit ?? config.POSTS_PER_RUN;
  try {
    await collect();
  } catch (e) {
    log.warn(`collect lỗi: ${(e as Error).message}`);
  }

  const candidates = db
    .prepare(
      `SELECT * FROM items WHERE status = 'new' AND created_at >= datetime('now', '-48 hours')
       ORDER BY created_at DESC LIMIT 80`,
    )
    .all() as Item[];
  if (candidates.length === 0) {
    log.info("Không có item mới để xử lý");
    return [];
  }

  const scores = await scoreItems(candidates);
  const upd = db.prepare("UPDATE items SET score = ? WHERE id = ?");
  const byId = new Map(scores.map((s) => [s.id, s.score]));
  db.transaction(() => {
    for (const c of candidates) {
      c.score = byId.get(c.id) ?? 0;
      upd.run(c.score, c.id);
    }
  })();

  const picked = pickBalanced(candidates, limit);
  // Item cũ hơn 2 ngày mà chưa được chọn thì bỏ qua để không tồn đọng.
  db.prepare("UPDATE items SET status = 'skipped' WHERE status = 'new' AND created_at < datetime('now', '-2 days')").run();

  log.info(`Chọn ${picked.length}/${candidates.length} item: ${picked.map((p) => `${p.title}(${p.score})`).join(", ")}`);
  const ids: number[] = [];
  for (const item of picked) {
    const id = await processItem(item);
    if (id) ids.push(id);
  }
  const ok = ids.filter((id) => getPost(id)?.status !== "failed").length;
  await safeNotify(`✅ DevPulse đã tạo ${ok}/${picked.length} bài mới${config.AUTO_APPROVE ? " (tự duyệt)" : ", chờ duyệt"}.`);
  return ids;
}

export async function handleAction(postId: number, action: Action): Promise<void> {
  const post = getPost(postId) as Post | undefined;
  if (!post) throw new Error(`Không tìm thấy post #${postId}`);
  if (action === "reject") {
    // Bấm "Đăng" rồi "Bỏ" liên tiếp (cùng lô getUpdates, trước khi nút bị gỡ): không gỡ bài đã đăng.
    if (post.status === "published") throw new Error(`Post #${postId} đã đăng, không thể bỏ`);
    setPostStatus(postId, "rejected");
    log.info(`Post #${postId} bị từ chối`);
    return;
  }
  if (post.status === "published") {
    log.info(`Post #${postId} đã đăng trước đó, bỏ qua`);
    return;
  }
  setPostStatus(postId, "approved");
  try {
    await publishPost(post, { blogOnly: action === "blog_only" });
    db.prepare("UPDATE posts SET status = 'published', error = NULL, published_at = datetime('now') WHERE id = ?").run(postId);
    const pubs = db
      .prepare("SELECT platform, status, url, error FROM publications WHERE post_id = ?")
      .all(postId) as { platform: string; status: string; url: string | null; error: string | null }[];
    const lines = pubs.map((p) => `${p.status === "ok" ? "✅" : p.status === "skipped" ? "⏭" : "❌"} ${p.platform}${p.url ? ` ${p.url}` : ""}${p.error ? ` – ${p.error}` : ""}`);
    await safeNotify(`📢 Đã đăng "${post.title}"\n${lines.join("\n")}`);
  } catch (e) {
    const msg = (e as Error).message;
    setPostStatus(postId, "failed", msg);
    await safeNotify(`❌ Đăng "${post.title}" lỗi: ${msg}`);
    throw e;
  }
}
