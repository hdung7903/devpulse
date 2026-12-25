import * as cheerio from "cheerio";
import type { Item } from "../db.js";
import { log } from "../log.js";
import { safeFetch } from "../net/safeFetch.js";

export type Enrichment = {
  readme?: string;
  articleText?: string;
  ogImage?: string;
  repoMeta?: { stars?: number; license?: string | null; topics?: string[]; homepage?: string | null; description?: string | null };
};

const UA = "Mozilla/5.0 (X11; Linux x86_64) DevPulseBot/0.1 (+https://blog.hdung7903.id.vn)";

function ghHeaders(accept: string): Record<string, string> {
  const h: Record<string, string> = { accept, "user-agent": UA, "x-github-api-version": "2022-11-28" };
  if (process.env.GITHUB_TOKEN) h.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return h;
}

async function enrichRepo(item: Item): Promise<Enrichment> {
  const m = item.url.match(/github\.com\/([^/]+)\/([^/#?]+)/);
  if (!m) return {};
  const [, owner, repo] = m;
  const out: Enrichment = { ogImage: `https://opengraph.githubassets.com/1/${owner}/${repo}` };
  const [readmeRes, metaRes] = await Promise.allSettled([
    fetch(`https://api.github.com/repos/${owner}/${repo}/readme`, {
      headers: ghHeaders("application/vnd.github.raw"),
      signal: AbortSignal.timeout(20000),
    }),
    fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: ghHeaders("application/vnd.github+json"),
      signal: AbortSignal.timeout(20000),
    }),
  ]);
  if (readmeRes.status === "fulfilled" && readmeRes.value.ok) {
    out.readme = (await readmeRes.value.text()).slice(0, 12000);
  }
  if (metaRes.status === "fulfilled" && metaRes.value.ok) {
    const j = (await metaRes.value.json()) as {
      stargazers_count?: number;
      license?: { spdx_id?: string } | null;
      topics?: string[];
      homepage?: string | null;
      description?: string | null;
    };
    out.repoMeta = {
      stars: j.stargazers_count,
      license: j.license?.spdx_id ?? null,
      topics: j.topics ?? [],
      homepage: j.homepage || null,
      description: j.description ?? null,
    };
  }
  return out;
}

async function enrichNews(item: Item): Promise<Enrichment> {
  // URL do bên ngoài cung cấp (HN/RSS) -> safeFetch chặn IP nội bộ; cắt ở 2MB để cheerio không bị DoS.
  const res = await safeFetch(item.url, { maxBytes: 2_000_000, truncate: true, accept: "text/html,*/*;q=0.5" });
  if (res.status < 200 || res.status >= 300 || !/html|xml/i.test(res.contentType)) return {};
  const $ = cheerio.load(res.body.toString("utf8"));
  const og = $('meta[property="og:image"]').attr("content") || $('meta[name="twitter:image"]').attr("content");
  $("script,style,nav,header,footer,aside,form,noscript").remove();
  const root = $("article").first().length ? $("article").first() : $("body");
  const text = root
    .find("p")
    .map((_, p) => $(p).text().replace(/\s+/g, " ").trim())
    .get()
    .filter((t) => t.length > 40)
    .join("\n\n");
  return {
    ogImage: og ? new URL(og, res.url).toString() : undefined,
    articleText: text.slice(0, 8000) || undefined,
  };
}

/** Lấy thêm ngữ cảnh cho item. Không bao giờ throw. */
export async function enrich(item: Item): Promise<Enrichment> {
  try {
    return item.kind === "repo" ? await enrichRepo(item) : await enrichNews(item);
  } catch (e) {
    log.warn(`enrich ${item.url} lỗi: ${(e as Error).message}`);
    return {};
  }
}
