import fs from "node:fs";
import { config } from "../config.js";

const graph = (p: string) => `https://graph.facebook.com/${config.FB_GRAPH_VERSION}/${p}`;

async function graphJson(res: Response) {
  const text = await res.text();
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Facebook HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  if (!res.ok || data?.error) {
    throw new Error(`Facebook: ${data?.error?.message ?? `HTTP ${res.status}`}`);
  }
  return data;
}

async function graphPost(p: string, params: Record<string, string>) {
  const body = new URLSearchParams({ ...params, access_token: config.FB_PAGE_TOKEN! });
  return graphJson(await fetch(graph(p), { method: "POST", body }));
}

/** Bài viết dạng link lên Page. */
export async function postLink(message: string, link: string): Promise<{ id: string; url: string }> {
  const data = await graphPost(`${config.FB_PAGE_ID}/feed`, { message, link });
  const id = String(data.id);
  return { id, url: `https://www.facebook.com/${id}` };
}

/** Đăng Reel: start -> upload binary lên rupload -> finish. */
export async function postReel(videoAbsPath: string, description: string): Promise<{ id: string; url: string }> {
  const start = await graphPost(`${config.FB_PAGE_ID}/video_reels`, { upload_phase: "start" });
  const videoId = String(start.video_id);
  const uploadUrl: string =
    start.upload_url ?? `https://rupload.facebook.com/video-upload/${config.FB_GRAPH_VERSION}/${videoId}`;

  const buf = fs.readFileSync(videoAbsPath);
  const up = await graphJson(
    await fetch(uploadUrl, {
      method: "POST",
      headers: {
        Authorization: `OAuth ${config.FB_PAGE_TOKEN}`,
        offset: "0",
        file_size: String(buf.length),
        "Content-Type": "application/octet-stream",
      },
      body: buf,
    }),
  );
  if (up.success === false) throw new Error("Facebook: upload Reel thất bại");

  await graphPost(`${config.FB_PAGE_ID}/video_reels`, {
    upload_phase: "finish",
    video_id: videoId,
    video_state: "PUBLISHED",
    description,
  });
  return { id: videoId, url: `https://www.facebook.com/reel/${videoId}` };
}
