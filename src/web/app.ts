import path from "node:path";
import { Hono } from "hono";
import { serveStatic } from "@hono/node-server/serve-static";
import { isAdminRequest } from "./auth.js";
import { config } from "../config.js";
import { db, type Post } from "../db.js";
import { applyAffiliate, resolveLink } from "../affiliate.js";
import { oauthRoutes } from "../publishers/index.js";
import { admin } from "./admin.js";
import { aboutPage, privacyPage, termsPage } from "./pages.js";
import { listPage, postPage, renderMarkdown, rssFeed, sitemap, esc, layout } from "./views.js";

export const app = new Hono();

const PAGE_SIZE = 12;

app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  // Blog không dùng JS; JSON-LD là script dữ liệu nên không bị ảnh hưởng.
  c.header(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self' data:; media-src 'self'; style-src 'self' 'unsafe-inline'; " +
      "script-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  );
});

app.get("/", (c) => {
  const page = Math.max(1, Math.min(1000, Number(c.req.query("page")) || 1));
  const kindQ = c.req.query("kind");
  const kind = kindQ === "repo" || kindQ === "news" ? kindQ : undefined;
  const tag = (c.req.query("tag") ?? "").trim().slice(0, 60) || undefined;

  const where = ["status = 'published'"];
  const params: unknown[] = [];
  if (kind) {
    where.push("kind = ?");
    params.push(kind);
  }
  if (tag) {
    where.push("EXISTS (SELECT 1 FROM json_each(posts.tags) WHERE lower(json_each.value) = lower(?))");
    params.push(tag);
  }
  const rows = db
    .prepare(
      `SELECT * FROM posts WHERE ${where.join(" AND ")}
       ORDER BY COALESCE(published_at, created_at) DESC, id DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE) as Post[];
  return c.html(listPage(rows.slice(0, PAGE_SIZE), { page, hasNext: rows.length > PAGE_SIZE, tag, kind }));
});

app.get("/p/:slug", (c) => {
  const p = db.prepare("SELECT * FROM posts WHERE slug = ? AND status = 'published'").get(c.req.param("slug")) as
    | Post
    | undefined;
  if (!p) return c.html(notFound(), 404);
  const html = renderMarkdown(applyAffiliate(p.body_md, { postSlug: p.slug, selfHostable: !!p.self_hostable }));
  c.header("Cache-Control", "public, max-age=300");
  return c.html(postPage(p, html));
});

app.get("/feed.xml", (c) => {
  const posts = db
    .prepare("SELECT * FROM posts WHERE status = 'published' ORDER BY COALESCE(published_at, created_at) DESC LIMIT 30")
    .all() as Post[];
  c.header("Content-Type", "application/rss+xml; charset=utf-8");
  c.header("Cache-Control", "public, max-age=600");
  return c.body(rssFeed(posts));
});

app.get("/sitemap.xml", (c) => {
  const posts = db
    .prepare("SELECT slug, published_at, created_at FROM posts WHERE status = 'published' ORDER BY id DESC LIMIT 5000")
    .all() as Pick<Post, "slug" | "published_at" | "created_at">[];
  c.header("Content-Type", "application/xml; charset=utf-8");
  return c.body(sitemap(posts));
});

app.use(
  "/brand/*",
  serveStatic({
    root: path.resolve("assets/brand"),
    rewriteRequestPath: (p) => p.replace(/^\/brand/, ""),
    onFound: (_p, c) => c.header("Cache-Control", "public, max-age=86400"),
  }),
);
app.get("/about", (c) => c.html(aboutPage()));
app.get("/privacy", (c) => c.html(privacyPage()));
app.get("/terms", (c) => c.html(termsPage()));

app.get("/robots.txt", (c) =>
  c.text(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /go/\nDisallow: /auth/\n\nSitemap: ${config.PUBLIC_URL}/sitemap.xml\n`),
);

app.get("/healthz", (c) => {
  const row = db.prepare("SELECT COUNT(*) AS n FROM posts WHERE status = 'published'").get() as { n: number };
  return c.json({ ok: true, published: row.n });
});

app.get("/go/:slug", (c) => {
  const slug = c.req.param("slug");
  const url = resolveLink(slug);
  if (!url) return c.text("Không tìm thấy link", 404);
  const from = (c.req.query("from") ?? "").slice(0, 200) || null;
  const referer = (c.req.header("referer") ?? "").slice(0, 500) || null;
  db.prepare("INSERT INTO clicks(link_slug, post_slug, referer) VALUES (?, ?, ?)").run(slug, from, referer);
  c.header("Cache-Control", "no-store");
  c.header("X-Robots-Tag", "noindex, nofollow");
  return c.redirect(url, 302);
});

// Chỉ phục vụ media của bài đã đăng; bài review/rejected/failed chỉ admin xem được.
app.use("/media/*", async (c, next) => {
  const m = c.req.path.match(/^\/media\/posts\/(\d+)\//);
  if (!m) return c.text("Not found", 404);
  const row = db.prepare("SELECT status FROM posts WHERE id = ?").get(Number(m[1])) as { status: string } | undefined;
  if (!row || (row.status !== "published" && !isAdminRequest(c))) return c.text("Not found", 404);
  await next();
  if (row.status !== "published") c.res.headers.set("Cache-Control", "private, no-store");
});
app.use(
  "/media/*",
  serveStatic({
    root: config.MEDIA_DIR,
    rewriteRequestPath: (p) => p.replace(/^\/media/, ""),
    onFound: (_path, c) => {
      c.header("Cache-Control", "public, max-age=2592000, immutable");
    },
  }),
);
app.get("/media/*", (c) => c.text("Not found", 404));

app.route("/admin", admin);
app.route("/auth", oauthRoutes); // routes trong oauth.ts không có tiền tố

app.notFound((c) => c.html(notFound(), 404));
app.onError((err, c) => {
  console.error("web error", err);
  return c.text("Lỗi máy chủ", 500);
});

function notFound() {
  return layout(
    { title: "Không tìm thấy – DevPulse", description: "Trang không tồn tại", path: "/404", noindex: true },
    `<div class="empty"><h1>404</h1><p>Trang không tồn tại. <a href="/">${esc("Về trang chủ")}</a></p></div>`,
  );
}
