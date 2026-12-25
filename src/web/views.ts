import { Marked, type Tokens } from "marked";
import { config } from "../config.js";
import type { Post } from "../db.js";

export const esc = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export const abs = (p: string) => (/^https?:\/\//.test(p) ? p : `${config.PUBLIC_URL}${p.startsWith("/") ? "" : "/"}${p}`);
export const mediaUrl = (rel: string | null | undefined) =>
  rel ? `/media/${rel.split("/").map(encodeURIComponent).join("/")}` : null;
export const parseTags = (t: string): string[] => {
  try {
    const v = JSON.parse(t);
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
};

const SAFE_HREF = /^(https?:|mailto:|\/(?!\/)|#)/i; // chặn cả "//evil.com"
export const safeHref = (u: string) => (SAFE_HREF.test(u.trim()) ? u : "#");

/** Markdown → HTML: không cho HTML thô, chặn href nguy hiểm (javascript:, data:...). */
const md = new Marked({
  gfm: true,
  renderer: {
    html(token: Tokens.HTML | Tokens.Tag) {
      return esc(token.text);
    },
  },
  walkTokens(token) {
    if (token.type === "link" || token.type === "image") {
      const t = token as Tokens.Link | Tokens.Image;
      if (!SAFE_HREF.test(t.href.trim())) t.href = "#";
    }
  },
});

/** Link ngoài (có thể do README/bài gốc chèn vào) không được "bảo chứng" SEO; link affiliate gắn sponsored. */
export const renderMarkdown = (src: string) =>
  (md.parse(src, { async: false }) as string)
    .replace(/<a href="(https?:)/gi, '<a rel="nofollow ugc noopener noreferrer" target="_blank" href="$1')
    .replace(/<a href="\/go\//g, '<a rel="sponsored nofollow" href="/go/');

const fmtDate = (s: string | null) => {
  if (!s) return "";
  const d = new Date(s.includes("T") ? s : s.replace(" ", "T") + "Z");
  return d.toLocaleDateString("vi-VN", { timeZone: config.TZ, day: "2-digit", month: "2-digit", year: "numeric" });
};
export const isoDate = (s: string | null) =>
  s ? new Date(s.includes("T") ? s : s.replace(" ", "T") + "Z").toISOString() : new Date().toISOString();

export const CSS = `
:root{--bg:#fafafa;--fg:#1b1d22;--muted:#5e6472;--card:#fff;--border:#e4e6eb;--accent:#2563eb;--chip:#eef2ff;--code:#f3f4f6}
@media (prefers-color-scheme:dark){:root{--bg:#0e1116;--fg:#e6e8ee;--muted:#9aa3b2;--card:#161b22;--border:#262c36;--accent:#60a5fa;--chip:#1e293b;--code:#1b2230}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.65 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans",sans-serif}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
.wrap{max-width:860px;margin:0 auto;padding:0 18px}
header.site{border-bottom:1px solid var(--border);background:var(--card)}
header.site .wrap{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;flex-wrap:wrap}
.brand{font-weight:800;font-size:20px;color:var(--fg)}.brand span{color:var(--accent)}
.tagline{color:var(--muted);font-size:14px}
nav.kinds a{margin-left:14px;font-size:14px;color:var(--muted)}nav.kinds a.on{color:var(--accent);font-weight:600}
main{padding:26px 0 40px}
.card{display:grid;grid-template-columns:200px 1fr;gap:16px;background:var(--card);border:1px solid var(--border);border-radius:12px;padding:14px;margin-bottom:16px}
.card img{width:100%;aspect-ratio:16/10;object-fit:cover;object-position:top;border-radius:8px;background:var(--code)}
.card h2{margin:0 0 6px;font-size:19px;line-height:1.35}.card h2 a{color:var(--fg)}
.card p{margin:0 0 8px;color:var(--muted);font-size:15px}
@media (max-width:620px){.card{grid-template-columns:1fr}}
.meta{font-size:13px;color:var(--muted);display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.chip{display:inline-block;background:var(--chip);color:var(--accent);border-radius:999px;padding:1px 10px;font-size:12px}
.kind{font-weight:700;text-transform:uppercase;font-size:11px;letter-spacing:.04em}
article h1{font-size:30px;line-height:1.25;margin:6px 0 10px}
article.static h2{margin-top:28px}article.static li{margin:6px 0}article.static hr{margin:36px 0;border:0;border-top:1px solid var(--border)}
article .cover{width:100%;max-height:420px;object-fit:cover;object-position:top;border-radius:12px;border:1px solid var(--border);margin:14px 0}
article video{width:100%;max-width:380px;aspect-ratio:9/16;object-fit:cover;object-position:top;display:block;margin:14px auto;border-radius:12px;background:#000}
.content{font-size:17px}.content img{max-width:100%}
.content pre{background:var(--code);padding:14px;border-radius:8px;overflow:auto;font-size:14px}
.content code{background:var(--code);padding:1px 5px;border-radius:4px;font-size:.92em}.content pre code{padding:0;background:none}
.content blockquote{border-left:3px solid var(--accent);margin:0;padding:2px 14px;color:var(--muted)}
.content table{border-collapse:collapse}.content td,.content th{border:1px solid var(--border);padding:4px 8px}
.note{font-size:13px;color:var(--muted);border-top:1px solid var(--border);margin-top:28px;padding-top:12px}
.source{margin:18px 0;padding:12px 14px;background:var(--card);border:1px solid var(--border);border-radius:10px;font-size:15px}
.pager{display:flex;justify-content:space-between;margin-top:20px}
footer.site{border-top:1px solid var(--border);padding:20px 0;color:var(--muted);font-size:14px}
footer.site .wrap{display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px}
footer.site a{margin-right:14px}
.empty{color:var(--muted);text-align:center;padding:40px 0}
`;

type Meta = {
  title: string;
  description: string;
  path: string;
  image?: string | null;
  type?: "website" | "article";
  jsonLd?: unknown;
  noindex?: boolean;
};

export function layout(meta: Meta, body: string, opts: { kind?: string } = {}) {
  const url = abs(meta.path);
  const img = meta.image ? abs(meta.image) : null;
  const social = [
    ["Facebook", process.env.SOCIAL_FB],
    ["TikTok", process.env.SOCIAL_TIKTOK],
    ["YouTube", process.env.SOCIAL_YT],
  ].filter(([, v]) => v && /^https?:\/\//.test(v));
  return `<!doctype html>
<html lang="vi"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(meta.title)}</title>
<meta name="description" content="${esc(meta.description)}">
<link rel="canonical" href="${esc(url)}">
${meta.noindex ? '<meta name="robots" content="noindex">' : ""}
<meta property="og:site_name" content="DevPulse"><meta property="og:locale" content="vi_VN">
<meta property="og:type" content="${meta.type ?? "website"}">
<meta property="og:title" content="${esc(meta.title)}"><meta property="og:description" content="${esc(meta.description)}">
<meta property="og:url" content="${esc(url)}">
${img ? `<meta property="og:image" content="${esc(img)}"><meta name="twitter:image" content="${esc(img)}">` : ""}
<meta name="twitter:card" content="${img ? "summary_large_image" : "summary"}">
<meta name="twitter:title" content="${esc(meta.title)}"><meta name="twitter:description" content="${esc(meta.description)}">
<link rel="alternate" type="application/rss+xml" title="DevPulse" href="/feed.xml">
${meta.jsonLd ? `<script type="application/ld+json">${JSON.stringify(meta.jsonLd).replace(/</g, "\\u003c")}</script>` : ""}
<style>${CSS}</style>
</head><body>
<header class="site"><div class="wrap">
<div><a class="brand" href="/">Dev<span>Pulse</span></a> <span class="tagline">— Tin công nghệ &amp; repo hot mỗi ngày</span></div>
<nav class="kinds"><a href="/" class="${!opts.kind ? "on" : ""}">Tất cả</a><a href="/?kind=repo" class="${opts.kind === "repo" ? "on" : ""}">Repo</a><a href="/?kind=news" class="${opts.kind === "news" ? "on" : ""}">Tin tức</a></nav>
</div></header>
<main><div class="wrap">${body}</div></main>
<footer class="site"><div class="wrap">
<div>© ${new Date().getFullYear()} DevPulse · <a href="/about">Giới thiệu</a><a href="/privacy">Quyền riêng tư</a><a href="/terms">Điều khoản</a><a href="/feed.xml">RSS</a></div>
<div>${social.map(([n, v]) => `<a href="${esc(v)}" rel="noopener" target="_blank">${n}</a>`).join("")}</div>
</div></footer>
</body></html>`;
}

const kindLabel = (k: string) => (k === "repo" ? "Repo" : "Tin tức");

export function postCard(p: Post) {
  const img = mediaUrl(p.cover_path);
  const tags = parseTags(p.tags).slice(0, 4);
  return `<div class="card">
${img ? `<a href="/p/${esc(p.slug)}"><img src="${esc(img)}" alt="${esc(p.title)}" loading="lazy"></a>` : `<div></div>`}
<div><div class="meta"><span class="kind">${kindLabel(p.kind)}</span><span>${fmtDate(p.published_at ?? p.created_at)}</span></div>
<h2><a href="/p/${esc(p.slug)}">${esc(p.title)}</a></h2>
<p>${esc(p.excerpt)}</p>
<div class="meta">${tags.map((t) => `<a class="chip" href="/?tag=${encodeURIComponent(t)}">#${esc(t)}</a>`).join("")}</div>
</div></div>`;
}

export function listPage(
  posts: Post[],
  o: { page: number; hasNext: boolean; tag?: string; kind?: string },
) {
  const q = (page: number) => {
    const sp = new URLSearchParams();
    if (o.kind) sp.set("kind", o.kind);
    if (o.tag) sp.set("tag", o.tag);
    if (page > 1) sp.set("page", String(page));
    const s = sp.toString();
    return s ? `/?${s}` : "/";
  };
  const heading = o.tag ? `<h1>#${esc(o.tag)}</h1>` : "";
  const body = `${heading}${posts.length ? posts.map(postCard).join("") : `<div class="empty">Chưa có bài viết nào.</div>`}
<div class="pager"><span>${o.page > 1 ? `<a href="${esc(q(o.page - 1))}">← Mới hơn</a>` : ""}</span><span>${o.hasNext ? `<a href="${esc(q(o.page + 1))}">Cũ hơn →</a>` : ""}</span></div>`;
  const title = o.tag ? `#${o.tag} – DevPulse` : "DevPulse — Tin công nghệ & repo hot mỗi ngày";
  return layout(
    {
      title,
      description: "Điểm tin công nghệ, review repo GitHub đang hot và hướng dẫn tự host bằng tiếng Việt, cập nhật mỗi ngày.",
      path: q(o.page),
      image: "/brand/og-default-1200x630.png",
      noindex: o.page > 1,
    },
    body,
    { kind: o.kind },
  );
}

export function postPage(p: Post, html: string) {
  const cover = mediaUrl(p.cover_path);
  const video = mediaUrl(p.video_path);
  const tags = parseTags(p.tags);
  const path = `/p/${p.slug}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: p.title,
    description: p.excerpt,
    datePublished: isoDate(p.published_at ?? p.created_at),
    dateModified: isoDate(p.published_at ?? p.created_at),
    mainEntityOfPage: abs(path),
    url: abs(path),
    image: cover ? [abs(cover)] : undefined,
    keywords: tags.join(", "),
    inLanguage: "vi-VN",
    author: { "@type": "Organization", name: "DevPulse" },
    publisher: { "@type": "Organization", name: "DevPulse" },
  };
  const body = `<article>
<div class="meta"><span class="kind">${kindLabel(p.kind)}</span><span>${fmtDate(p.published_at ?? p.created_at)}</span></div>
<h1>${esc(p.title)}</h1>
<div class="meta">${tags.map((t) => `<a class="chip" href="/?tag=${encodeURIComponent(t)}">#${esc(t)}</a>`).join("")}</div>
${cover ? `<img class="cover" src="${esc(cover)}" alt="${esc(p.title)}">` : ""}
${video ? `<video controls preload="metadata" playsinline ${cover ? `poster="${esc(cover)}"` : ""} src="${esc(video)}"></video>` : ""}
<div class="content">${html}</div>
<div class="source">Nguồn: <a href="${esc(safeHref(p.source_url))}" rel="noopener nofollow" target="_blank">${esc(p.source_url)}</a></div>
<div class="note">Bài viết có thể chứa link affiliate – DevPulse nhận hoa hồng mà bạn không tốn thêm chi phí.<br>
Nội dung được hỗ trợ bởi AI và biên tập bởi DevPulse.</div>
</article>`;
  return layout(
    { title: `${p.title} – DevPulse`, description: p.excerpt, path, image: cover, type: "article", jsonLd },
    body,
  );
}

export const xmlEsc = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    // bỏ ký tự điều khiển không hợp lệ trong XML
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

export function rssFeed(posts: Post[]) {
  const items = posts
    .map((p) => {
      const url = abs(`/p/${p.slug}`);
      const cover = mediaUrl(p.cover_path);
      return `<item><title>${xmlEsc(p.title)}</title><link>${xmlEsc(url)}</link><guid isPermaLink="true">${xmlEsc(url)}</guid>
<pubDate>${new Date(isoDate(p.published_at ?? p.created_at)).toUTCString()}</pubDate>
<description>${xmlEsc(p.excerpt)}</description>
${parseTags(p.tags).map((t) => `<category>${xmlEsc(t)}</category>`).join("")}
${cover ? `<enclosure url="${xmlEsc(abs(cover))}" type="${cover.endsWith(".png") ? "image/png" : "image/jpeg"}" length="0"/>` : ""}</item>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<title>DevPulse</title><link>${xmlEsc(config.PUBLIC_URL)}/</link>
<description>Tin công nghệ &amp; repo hot mỗi ngày</description><language>vi</language>
<atom:link href="${xmlEsc(abs("/feed.xml"))}" rel="self" type="application/rss+xml"/>
${items}
</channel></rss>`;
}

export function sitemap(posts: Pick<Post, "slug" | "published_at" | "created_at">[]) {
  const urls = [
    `<url><loc>${xmlEsc(config.PUBLIC_URL)}/</loc><changefreq>daily</changefreq></url>`,
    ...["/about", "/privacy", "/terms"].map((p) => `<url><loc>${xmlEsc(abs(p))}</loc></url>`),
    ...posts.map(
      (p) =>
        `<url><loc>${xmlEsc(abs(`/p/${p.slug}`))}</loc><lastmod>${isoDate(p.published_at ?? p.created_at)}</lastmod></url>`,
    ),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>`;
}
