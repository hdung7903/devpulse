import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Gọi TRƯỚC khi import module của app: DATA_DIR tạm, tắt token thật. */
export function testEnv(extra: Record<string, string> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dp-test-"));
  for (const k of Object.keys(process.env)) {
    if (/^(TELEGRAM_|FB_|YT_|TIKTOK_|ANTHROPIC_)/.test(k)) delete process.env[k];
  }
  Object.assign(process.env, { DATA_DIR: dir, PUBLIC_URL: "http://localhost:4320", CRON_GENERATE: "off" }, extra);
  return dir;
}

export type Call = { url: string; method: string };

/** Mock fetch cho Facebook/Telegram, chặn mọi request khác. */
export function mockFetch(opts: { telegramFail?: boolean } = {}) {
  const calls: Call[] = [];
  const json = (o: unknown, status = 200) =>
    new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, method: init.method ?? "GET" });
    if (url.includes("telegram.org")) {
      if (opts.telegramFail) return json({ ok: false, description: "mock fail" }, 400);
      return json({ ok: true, result: { message_id: 1 } });
    }
    if (url.includes("facebook.com")) {
      if (url.includes("video_reels") && String(init.body).includes("start")) return json({ video_id: "v1", upload_url: "https://rupload.facebook.com/x" });
      return json({ id: "p1", success: true });
    }
    throw new Error(`mock: chặn request ${url}`);
  }) as typeof fetch;
  return calls;
}

export function insertPost(db: any, over: Record<string, unknown> = {}): number {
  const row = {
    slug: `p-${Math.random().toString(36).slice(2)}`, kind: "repo", title: "T", excerpt: "E", body_md: "B",
    tags: "[]", source_url: "https://github.com/a/b", social_caption: "C", video_script: "[]", status: "review", ...over,
  };
  const cols = Object.keys(row);
  return Number(
    db.prepare(`INSERT INTO posts(${cols.join(",")}) VALUES (${cols.map((c) => "@" + c).join(",")})`).run(row).lastInsertRowid,
  );
}
