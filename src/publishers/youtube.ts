import fs from "node:fs";
import { config } from "../config.js";
import { kvGet, kvSet } from "../db.js";

export type YtTokens = { access_token?: string; refresh_token: string; expires_at?: number };

export async function ytAccessToken(): Promise<string> {
  const t = kvGet<YtTokens>("yt_tokens");
  if (!t?.refresh_token) throw new Error("YouTube chưa kết nối – mở /auth/youtube?token=ADMIN_TOKEN");
  if (t.access_token && t.expires_at && t.expires_at > Date.now() + 60_000) return t.access_token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: config.YT_CLIENT_ID!,
      client_secret: config.YT_CLIENT_SECRET!,
      refresh_token: t.refresh_token,
      grant_type: "refresh_token",
    }),
  });
  const data: any = await res.json();
  if (!res.ok) throw new Error(`YouTube token: ${data.error_description ?? data.error ?? res.status}`);
  kvSet("yt_tokens", { ...t, access_token: data.access_token, expires_at: Date.now() + data.expires_in * 1000 });
  return data.access_token;
}

function shortsTitle(title: string) {
  const tag = " #Shorts";
  return (title.length + tag.length > 100 ? title.slice(0, 100 - tag.length - 1) + "…" : title) + tag;
}

/**
 * Upload Shorts (video dọc ≤ 3 phút). Lưu ý: project Google Cloud chưa qua audit
 * (API project tạo sau 28/07/2020) thì video bị khóa ở chế độ private.
 */
export async function uploadShort(
  videoAbsPath: string,
  meta: { title: string; description: string; tags: string[] },
): Promise<{ id: string; url: string }> {
  const token = await ytAccessToken();
  const size = fs.statSync(videoAbsPath).size;
  const init = await fetch(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": "video/mp4",
        "X-Upload-Content-Length": String(size),
      },
      body: JSON.stringify({
        snippet: {
          title: shortsTitle(meta.title),
          description: meta.description.slice(0, 4900),
          tags: meta.tags.slice(0, 15),
          categoryId: "28",
          defaultLanguage: "vi",
          defaultAudioLanguage: "vi",
        },
        status: {
          privacyStatus: config.YT_PRIVACY,
          selfDeclaredMadeForKids: false,
          containsSyntheticMedia: true,
        },
      }),
    },
  );
  if (!init.ok) throw new Error(`YouTube init: HTTP ${init.status} ${(await init.text()).slice(0, 300)}`);
  const location = init.headers.get("location");
  if (!location) throw new Error("YouTube: không có upload URL");

  const put = await fetch(location, {
    method: "PUT",
    headers: { "Content-Type": "video/mp4", "Content-Length": String(size) },
    body: fs.readFileSync(videoAbsPath),
  });
  const data: any = await put.json().catch(() => ({}));
  if (!put.ok || !data.id) throw new Error(`YouTube upload: ${data?.error?.message ?? `HTTP ${put.status}`}`);
  return { id: data.id, url: `https://youtube.com/shorts/${data.id}` };
}
