import fs from "node:fs";
import path from "node:path";
import { config, enabled } from "../config.js";
import { db, enqueueJob, kvGet, kvSet, type Post } from "../db.js";
import { log } from "../log.js";

type Action = "approve" | "blog_only" | "reject";

const API = () => `https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}`;
const MAX_UPLOAD = 50 * 1024 * 1024;

async function call(method: string, body: Record<string, unknown> | FormData, signal?: AbortSignal) {
  const isForm = body instanceof FormData;
  const res = await fetch(`${API()}/${method}`, {
    method: "POST",
    headers: isForm ? undefined : { "Content-Type": "application/json" },
    body: isForm ? body : JSON.stringify(body),
    signal,
  });
  const d: any = await res.json().catch(() => ({}));
  if (!d.ok) throw new Error(`Telegram ${method}: ${d.description ?? `HTTP ${res.status}`}`);
  return d.result;
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);

const keyboard = (id: number) => ({
  inline_keyboard: [
    [
      { text: "✅ Đăng tất cả", callback_data: `a:${id}` },
      { text: "📝 Chỉ blog", callback_data: `b:${id}` },
      { text: "❌ Bỏ", callback_data: `r:${id}` },
    ],
  ],
});

function reviewCaption(post: Post) {
  const tags: string[] = JSON.parse(post.tags || "[]");
  const head = `<b>#${post.id} · ${esc(clip(post.title, 200))}</b>\n`;
  const tagLine = clip(tags.map((t) => "#" + t.replace(/\s+/g, "")).join(" "), 200);
  const tail = `\n\n${esc(tagLine)}\n🔗 ${esc(clip(post.source_url, 200))}`;
  // Giới hạn caption 1024 ký tự (sau khi parse HTML) – chừa dư cho entity
  return head + esc(clip(post.excerpt, Math.max(100, 1000 - head.length - tail.length))) + tail;
}

const abs = (rel: string | null) => (rel ? path.resolve(config.MEDIA_DIR, rel) : null);

/** Gửi bản nháp (video/ảnh/text) kèm nút duyệt cho admin. */
export async function sendForReview(post: Post): Promise<void> {
  if (!enabled.telegram) return;
  const chat_id = config.TELEGRAM_ADMIN_CHAT_ID!;
  const caption = reviewCaption(post);
  const reply_markup = JSON.stringify(keyboard(post.id));
  const video = abs(post.video_path);
  const cover = abs(post.cover_path);
  let msg: any;

  if (video && fs.existsSync(video) && fs.statSync(video).size <= MAX_UPLOAD) {
    const fd = new FormData();
    fd.set("chat_id", chat_id);
    fd.set("caption", caption);
    fd.set("parse_mode", "HTML");
    fd.set("supports_streaming", "true");
    fd.set("reply_markup", reply_markup);
    fd.set("video", new Blob([fs.readFileSync(video)], { type: "video/mp4" }), "video.mp4");
    msg = await call("sendVideo", fd);
  } else if (cover && fs.existsSync(cover)) {
    const fd = new FormData();
    fd.set("chat_id", chat_id);
    fd.set("caption", caption);
    fd.set("parse_mode", "HTML");
    fd.set("reply_markup", reply_markup);
    fd.set("photo", new Blob([fs.readFileSync(cover)]), path.basename(cover));
    msg = await call("sendPhoto", fd).catch(() => null);
  }
  if (!msg) {
    msg = await call("sendMessage", { chat_id, text: caption, parse_mode: "HTML", reply_markup: keyboard(post.id) });
  }
  db.prepare("UPDATE posts SET tg_message_id = ? WHERE id = ?").run(msg.message_id, post.id);
  // Người duyệt cần thấy đúng thứ sẽ lên mạng xã hội và các link trong bài (README/bài gốc có thể chứa prompt injection).
  await call("sendMessage", {
    chat_id,
    text: reviewDetails(post),
    parse_mode: "HTML",
    reply_parameters: { message_id: msg.message_id },
    link_preview_options: { is_disabled: true },
  }).catch((e) => log.warn(`Telegram gửi chi tiết duyệt lỗi: ${(e as Error).message}`));
}

/** Liệt kê domain của mọi link http(s) trong bài (trừ link affiliate nội bộ). */
export function linkDomains(md: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of md.matchAll(/https?:\/\/[^\s)\]>"']+/gi)) {
    try {
      const h = new URL(m[0]).hostname.replace(/^www\./, "");
      out.set(h, (out.get(h) ?? 0) + 1);
    } catch {
      /* bỏ qua */
    }
  }
  return out;
}

function reviewDetails(post: Post) {
  const domains = [...linkDomains(post.body_md)].map(([h, n]) => `${h}${n > 1 ? ` ×${n}` : ""}`);
  const text =
    `<b>Caption mạng xã hội #${post.id}:</b>\n${esc(clip(post.social_caption, 1500))}\n\n` +
    `<b>Link trong bài:</b> ${domains.length ? esc(domains.join(", ")) : "không có"}\n` +
    `<b>Độ dài bài:</b> ${post.body_md.length} ký tự`;
  return clip(text, 4000);
}

export async function notify(text: string): Promise<void> {
  if (!enabled.telegram) return;
  try {
    await call("sendMessage", { chat_id: config.TELEGRAM_ADMIN_CHAT_ID, text: clip(text, 4000) });
  } catch (e) {
    log.warn(`Telegram notify lỗi: ${(e as Error).message}`);
  }
}

/** Bài đang được xử lý, chặn bấm nút lặp (ví dụ "Đăng" rồi "Bỏ" trong cùng lô update). */
const inflight = new Set<number>();

const ACTIONS: Record<string, Action> = { a: "approve", b: "blog_only", r: "reject" };
const LABEL: Record<Action, string> = { approve: "✅ Đã đăng tất cả", blog_only: "📝 Đã đăng blog", reject: "❌ Đã bỏ" };

async function updateResult(cb: any, text: string) {
  const m = cb.message;
  if (!m) return;
  const base = { chat_id: m.chat.id, message_id: m.message_id };
  try {
    if (m.caption !== undefined) {
      await call("editMessageCaption", { ...base, caption: clip(`${m.caption}\n\n${text}`, 1024) });
    } else {
      await call("editMessageText", { ...base, text: clip(`${m.text ?? ""}\n\n${text}`, 4096) });
    }
  } catch (e) {
    log.warn(`Telegram edit lỗi: ${(e as Error).message}`);
  }
}

async function handleUpdate(u: any, onAction: (postId: number, action: Action) => Promise<void>) {
  const admin = String(config.TELEGRAM_ADMIN_CHAT_ID);

  if (u.callback_query) {
    const cb = u.callback_query;
    const chatId = String(cb.message?.chat?.id ?? cb.from?.id);
    if (chatId !== admin && String(cb.from?.id) !== admin) {
      await call("answerCallbackQuery", { callback_query_id: cb.id, text: "Không có quyền" }).catch(() => {});
      return;
    }
    const [k, idStr] = String(cb.data ?? "").split(":");
    const action = ACTIONS[k];
    const id = Number(idStr);
    if (!action || !id) return;
    if (inflight.has(id)) {
      await call("answerCallbackQuery", { callback_query_id: cb.id, text: "Bài này đang được xử lý" }).catch(() => {});
      return;
    }
    await call("answerCallbackQuery", { callback_query_id: cb.id, text: "Đang xử lý…" }).catch(() => {});
    // bỏ nút ngay để tránh bấm 2 lần
    if (cb.message) {
      await call("editMessageReplyMarkup", {
        chat_id: cb.message.chat.id,
        message_id: cb.message.message_id,
        reply_markup: { inline_keyboard: [] },
      }).catch(() => {});
    }
    // Không await: việc đăng có thể phải chờ job nặng (render) trong worker, vòng polling phải tiếp tục
    // để trả lời các nút khác và lệnh /status, /run.
    inflight.add(id);
    void (async () => {
      try {
        await onAction(id, action);
        await updateResult(cb, LABEL[action]);
      } catch (e) {
        await updateResult(cb, `⚠️ Lỗi: ${(e as Error).message}`);
        if (cb.message) {
          await call("editMessageReplyMarkup", {
            chat_id: cb.message.chat.id,
            message_id: cb.message.message_id,
            reply_markup: keyboard(id),
          }).catch(() => {});
        }
      } finally {
        inflight.delete(id);
      }
    })();
    return;
  }

  const m = u.message;
  if (!m?.text || String(m.chat.id) !== admin) return;
  const cmd = m.text.trim().split(/\s+/)[0].split("@")[0];
  if (cmd === "/status") {
    const rows = db.prepare("SELECT status, COUNT(*) n FROM posts GROUP BY status").all() as { status: string; n: number }[];
    const text = rows.length ? rows.map((r) => `${r.status}: ${r.n}`).join("\n") : "Chưa có bài nào.";
    await call("sendMessage", { chat_id: m.chat.id, text: `📊 Bài viết\n${text}` });
  } else if (cmd === "/run") {
    const id = enqueueJob("generate");
    await call("sendMessage", { chat_id: m.chat.id, text: `▶️ Đã xếp job generate #${id}` });
  } else if (cmd === "/start" || cmd === "/help") {
    await call("sendMessage", { chat_id: m.chat.id, text: "DevPulse bot\n/status – thống kê\n/run – tạo bài ngay" });
  }
}

let running = false;

/** Long polling getUpdates; không bao giờ làm crash tiến trình. */
export function startBot(onAction: (postId: number, action: Action) => Promise<void>): void {
  if (!enabled.telegram || running) return;
  running = true;
  (async () => {
    let backoff = 1000;
    await call("deleteWebhook", {}).catch(() => {});
    while (running) {
      try {
        const offset = kvGet<number>("tg_offset") ?? 0;
        const updates: any[] = await call(
          "getUpdates",
          { offset, timeout: 50, allowed_updates: ["message", "callback_query"] },
          AbortSignal.timeout(65_000),
        );
        for (const u of updates) {
          kvSet("tg_offset", u.update_id + 1);
          await handleUpdate(u, onAction).catch((e) => log.error(`Telegram update lỗi: ${(e as Error).message}`));
        }
        backoff = 1000;
      } catch (e) {
        log.warn(`Telegram polling lỗi: ${(e as Error).message}; thử lại sau ${backoff}ms`);
        await new Promise((r) => setTimeout(r, backoff));
        backoff = Math.min(backoff * 2, 60_000);
      }
    }
  })();
  log.info("Telegram bot đang chạy (long polling)");
}

export function stopBot() {
  running = false;
}
