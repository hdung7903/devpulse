import * as cheerio from "cheerio";
import Parser from "rss-parser";
import { config } from "../config.js";
import { db } from "../db.js";
import { log } from "../log.js";

export type RawItem = {
  source: "github" | "hn" | "rss";
  kind: "repo" | "news";
  external_id: string;
  url: string;
  title: string;
  summary?: string;
  meta?: Record<string, unknown>;
};

const UA = "Mozilla/5.0 (X11; Linux x86_64) DevPulseBot/0.1 (+https://blog.hdung7903.id.vn)";

async function fetchText(url: string) {
  const res = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return res.text();
}

/** GitHub Trending không có API chính thức nên đọc trang HTML. */
export async function githubTrending(): Promise<RawItem[]> {
  const html = await fetchText(`https://github.com/trending?since=${config.GITHUB_TRENDING_SINCE}`);
  const $ = cheerio.load(html);
  const out: RawItem[] = [];
  $("article.Box-row").each((_, el) => {
    const a = $(el).find("h2 a").first();
    const repo = (a.attr("href") ?? "").replace(/^\//, "").trim();
    if (!repo.includes("/")) return;
    const num = (s: string) => Number(s.replace(/[^0-9]/g, "")) || 0;
    const starsToday = num($(el).find("span.d-inline-block.float-sm-right").text());
    const stars = num($(el).find(`a[href="/${repo}/stargazers"]`).text());
    out.push({
      source: "github",
      kind: "repo",
      external_id: `gh:${repo.toLowerCase()}`,
      url: `https://github.com/${repo}`,
      title: repo,
      summary: $(el).find("p").text().trim(),
      meta: {
        language: $(el).find('[itemprop="programmingLanguage"]').text().trim() || null,
        stars,
        starsToday,
      },
    });
  });
  return out;
}

/** "owner/repo" nếu URL trỏ tới trang chính của một repo GitHub (bỏ qua http/www/.git/#/?query), ngược lại null. */
export function githubRepoOf(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol) || !/^(www\.)?github\.com$/i.test(u.hostname)) return null;
  const parts = u.pathname.split("/").filter(Boolean);
  if (parts.length !== 2) return null;
  const repo = parts[1].replace(/\.git$/i, "");
  return repo ? `${parts[0]}/${repo}` : null;
}

/** Hacker News: top stories có điểm cao. */
export async function hackerNews(limit = 30): Promise<RawItem[]> {
  // Có timeout: fetch treo ở đây làm treo collect -> runGenerate -> cả hàng đợi serial của worker (kể cả nút Telegram).
  const signal = () => AbortSignal.timeout(20000);
  const ids = (await (await fetch("https://hacker-news.firebaseio.com/v0/topstories.json", { signal: signal() })).json()) as number[];
  const stories = await Promise.all(
    ids.slice(0, limit).map(async (id) => {
      const r = await fetch(`https://hacker-news.firebaseio.com/v0/item/${id}.json`, { signal: signal() });
      return (await r.json()) as { id: number; title: string; url?: string; score: number; descendants?: number };
    }),
  );
  return stories
    .filter((s) => s && s.url && s.score >= 100)
    .map((s) => {
      const gh = githubRepoOf(s.url!);
      return {
        source: "hn" as const,
        kind: gh ? ("repo" as const) : ("news" as const),
        external_id: gh ? `gh:${gh.toLowerCase()}` : `url:${s.url}`,
        url: gh ? `https://github.com/${gh}` : s.url!,
        title: gh ?? s.title,
        summary: gh ? s.title : undefined,
        meta: { hnId: s.id, points: s.score, comments: s.descendants ?? 0, hnTitle: s.title },
      };
    });
}

export async function rssFeeds(): Promise<RawItem[]> {
  const parser = new Parser({ headers: { "user-agent": UA }, timeout: 20000 });
  const feeds = config.RSS_FEEDS.split(",").map((s) => s.trim()).filter(Boolean);
  const out: RawItem[] = [];
  const since = Date.now() - 36 * 3600 * 1000;
  for (const url of feeds) {
    try {
      const feed = await parser.parseURL(url);
      for (const it of feed.items.slice(0, 15)) {
        if (!it.link || !it.title) continue;
        if (it.isoDate && Date.parse(it.isoDate) < since) continue;
        out.push({
          source: "rss",
          kind: "news",
          external_id: `url:${it.link}`,
          url: it.link,
          title: it.title,
          summary: (it.contentSnippet ?? "").slice(0, 600),
          meta: { feed: feed.title ?? url },
        });
      }
    } catch (e) {
      log.warn(`RSS ${url} lỗi: ${(e as Error).message}`);
    }
  }
  return out;
}

/** Gom tất cả nguồn, lưu item mới vào DB. Trả về số item mới. */
export async function collect(): Promise<number> {
  const results = await Promise.allSettled([githubTrending(), hackerNews(), rssFeeds()]);
  const insert = db.prepare(
    `INSERT INTO items(source, kind, external_id, url, title, summary, meta)
     VALUES (@source, @kind, @external_id, @url, @title, @summary, @meta)
     ON CONFLICT(external_id) DO NOTHING`,
  );
  let added = 0;
  for (const r of results) {
    if (r.status === "rejected") {
      log.warn(`Nguồn lỗi: ${r.reason}`);
      continue;
    }
    for (const it of r.value) {
      const res = insert.run({ ...it, summary: it.summary ?? null, meta: JSON.stringify(it.meta ?? {}) });
      added += res.changes;
    }
  }
  log.info(`Thu thập xong: ${added} item mới`);
  return added;
}
