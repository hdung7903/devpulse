/**
 * TikTok Content Posting API v2.
 *
 * LƯU Ý: app chưa được TikTok audit thì direct post chỉ đăng được với quyền
 * riêng tư SELF_ONLY (chỉ mình tôi xem). Mode "inbox" (mặc định) đẩy video vào
 * hộp nháp TikTok của tài khoản – bạn mở app TikTok bấm đăng là xong, không cần audit.
 * Scope cần: video.upload (inbox), video.publish (direct).
 */
import fs from "node:fs";
import { config } from "../config.js";
import { kvGet, kvSet } from "../db.js";

const API = "https://open.tiktokapis.com";
const MB = 1024 * 1024;
const SINGLE_CHUNK_MAX = 64 * MB;
const CHUNK = 10 * MB;

export type TikTokTokens = {
  access_token: string;
  refresh_token: string;
  expires_at: number; // ms
  refresh_expires_at?: number;
  open_id?: string;
};

export async function tiktokAccessToken(): Promise<string> {
  const t = kvGet<TikTokTokens>("tiktok_tokens");
  if (!t?.refresh_token) throw new Error("TikTok chưa kết nối – mở /auth/tiktok?token=ADMIN_TOKEN");
  if (t.access_token && t.expires_at > Date.now() + 60_000) return t.access_token;
  const res = await fetch(`${API}/v2/oauth/token/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_key: config.TIKTOK_CLIENT_KEY!,
      client_secret: config.TIKTOK_CLIENT_SECRET!,
      grant_type: "refresh_token",
      refresh_token: t.refresh_token,
    }),
  });
  const d: any = await res.json();
  if (!res.ok || d.error) throw new Error(`TikTok token: ${d.error_description ?? d.error ?? res.status}`);
  saveTikTokTokens(d);
  return d.access_token;
}

export function saveTikTokTokens(d: any) {
  kvSet("tiktok_tokens", {
    access_token: d.access_token,
    refresh_token: d.refresh_token,
    expires_at: Date.now() + Number(d.expires_in) * 1000,
    refresh_expires_at: d.refresh_expires_in ? Date.now() + Number(d.refresh_expires_in) * 1000 : undefined,
    open_id: d.open_id,
  } satisfies TikTokTokens);
}

async function api(path: string, token: string, body: unknown) {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify(body ?? {}),
  });
  const d: any = await res.json().catch(() => ({}));
  if (!res.ok || (d.error && d.error.code && d.error.code !== "ok")) {
    throw new Error(`TikTok ${path}: ${d?.error?.message || d?.error?.code || `HTTP ${res.status}`}`);
  }
  return d.data ?? {};
}

/** Chia chunk theo luật TikTok: <64MB 1 chunk; lớn hơn chunk 10MB, chunk cuối gộp phần dư. */
export function chunkPlan(size: number) {
  if (size <= SINGLE_CHUNK_MAX) return { chunk_size: size, total_chunk_count: 1 };
  return { chunk_size: CHUNK, total_chunk_count: Math.floor(size / CHUNK) };
}

async function uploadChunks(uploadUrl: string, buf: Buffer, plan: { chunk_size: number; total_chunk_count: number }) {
  for (let i = 0; i < plan.total_chunk_count; i++) {
    const start = i * plan.chunk_size;
    const end = i === plan.total_chunk_count - 1 ? buf.length : start + plan.chunk_size; // exclusive
    const res = await fetch(uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": "video/mp4",
        "Content-Length": String(end - start),
        "Content-Range": `bytes ${start}-${end - 1}/${buf.length}`,
      },
      body: Uint8Array.from(buf.subarray(start, end)),
    });
    if (!res.ok && res.status !== 206) {
      throw new Error(`TikTok upload chunk ${i + 1}/${plan.total_chunk_count}: HTTP ${res.status}`);
    }
  }
}

async function waitStatus(token: string, publishId: string, timeoutMs = 120_000) {
  const until = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < until) {
    const d = await api("/v2/post/publish/status/fetch/", token, { publish_id: publishId });
    last = d.status;
    if (d.status === "PUBLISH_COMPLETE" || d.status === "SEND_TO_USER_INBOX") return d;
    if (d.status === "FAILED") throw new Error(`TikTok: đăng thất bại (${d.fail_reason ?? "không rõ"})`);
    await new Promise((r) => setTimeout(r, 5000));
  }
  return { status: last || "PROCESSING" };
}

export async function postTikTok(videoAbsPath: string, title: string): Promise<{ id: string; url: string | null }> {
  const token = await tiktokAccessToken();
  const buf = fs.readFileSync(videoAbsPath);
  const plan = chunkPlan(buf.length);
  const source_info = { source: "FILE_UPLOAD", video_size: buf.length, ...plan };

  let init: any;
  if (config.TIKTOK_MODE === "direct") {
    const creator = await api("/v2/post/publish/creator_info/query/", token, {});
    const options: string[] = creator.privacy_level_options ?? [];
    const privacy = options.includes(config.TIKTOK_PRIVACY) ? config.TIKTOK_PRIVACY : "SELF_ONLY";
    init = await api("/v2/post/publish/video/init/", token, {
      post_info: {
        title: title.slice(0, 2200),
        privacy_level: privacy,
        disable_duet: false,
        disable_stitch: false,
        disable_comment: false,
        is_aigc: true,
      },
      source_info,
    });
  } else {
    init = await api("/v2/post/publish/inbox/video/init/", token, { source_info });
  }

  await uploadChunks(init.upload_url, buf, plan);
  const st: any = await waitStatus(token, init.publish_id);
  const postId = st.publicaly_available_post_id?.[0] ?? st.publicly_available_post_id?.[0];
  const openId = kvGet<TikTokTokens>("tiktok_tokens")?.open_id;
  return {
    id: String(postId ?? init.publish_id),
    url: postId && openId ? `https://www.tiktok.com/@${openId}/video/${postId}` : null,
  };
}
