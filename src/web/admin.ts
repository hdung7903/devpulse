import { Hono, type Context, type Next } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { timingSafeEqual } from "node:crypto";
import { config } from "../config.js";
import { db, enqueueJob } from "../db.js";
import { esc } from "./views.js";

export const admin = new Hono();

const COOKIE = "dp_admin";

function tokenOk(t: string | undefined) {
  if (!config.ADMIN_TOKEN || !t) return false;
  const a = Buffer.from(t);
  const b = Buffer.from(config.ADMIN_TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function auth(c: Context, next: Next) {
  if (!config.ADMIN_TOKEN) return c.text("Admin bị tắt (chưa đặt ADMIN_TOKEN)", 403);
  const bearer = c.req.header("authorization")?.replace(/^Bearer\s+/i, "");
  const q = c.req.query("token");
  if (tokenOk(bearer) || tokenOk(getCookie(c, COOKIE))) return next();
  if (tokenOk(q)) {
    // Đăng nhập bằng ?token= một lần → lưu cookie rồi bỏ token khỏi URL
    setCookie(c, COOKIE, q!, {
      httpOnly: true,
      sameSite: "Strict",
      secure: config.PUBLIC_URL.startsWith("https"),
      path: "/admin",
      maxAge: 30 * 24 * 3600,
    });
    return c.redirect(c.req.path, 302);
  }
  return c.text("Forbidden", 403);
}

admin.use("*", auth);
admin.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("X-Robots-Tag", "noindex");
});

type Row = Record<string, unknown>;
const all = (sql: string, ...p: unknown[]) => db.prepare(sql).all(...p) as Row[];

const table = (rows: Row[], cols: string[], render: Partial<Record<string, (r: Row) => string>> = {}) =>
  rows.length
    ? `<table><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr>${rows
        .map((r) => `<tr>${cols.map((c) => `<td>${render[c] ? render[c]!(r) : esc(r[c])}</td>`).join("")}</tr>`)
        .join("")}</table>`
    : `<p class="muted">Trống</p>`;

const btn = (action: string, fields: Record<string, string | number>, label: string) =>
  `<form method="post" action="/admin/${action}" style="display:inline">${Object.entries(fields)
    .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
    .join("")}<button>${esc(label)}</button></form>`;

admin.get("/", (c) => {
  const byStatus = all("SELECT status, COUNT(*) AS n FROM posts GROUP BY status ORDER BY n DESC");
  const posts = all("SELECT id, slug, kind, title, status, error, created_at FROM posts ORDER BY id DESC LIMIT 20");
  const pubs = all(
    `SELECT post_id, platform, status, url, error FROM publications
     WHERE post_id IN (SELECT id FROM posts ORDER BY id DESC LIMIT 20)`,
  );
  const pubsByPost = new Map<number, Row[]>();
  for (const p of pubs) {
    const k = Number(p.post_id);
    pubsByPost.set(k, [...(pubsByPost.get(k) ?? []), p]);
  }
  const clicksByLink = all(
    `SELECT link_slug, COUNT(*) AS clicks FROM clicks WHERE created_at >= datetime('now','-7 days')
     GROUP BY link_slug ORDER BY clicks DESC`,
  );
  const clicksByPost = all(
    `SELECT COALESCE(post_slug,'(trực tiếp)') AS post_slug, COUNT(*) AS clicks FROM clicks
     WHERE created_at >= datetime('now','-7 days') GROUP BY post_slug ORDER BY clicks DESC LIMIT 20`,
  );
  const jobs = all("SELECT id, type, payload, status, error, created_at, finished_at FROM jobs ORDER BY id DESC LIMIT 15");
  const flash = c.req.query("ok") ? `<p class="flash">Đã xếp job #${esc(c.req.query("ok"))}</p>` : "";

  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>DevPulse Admin</title><style>
body{font:14px/1.5 system-ui,sans-serif;margin:0;padding:20px;background:#0e1116;color:#e6e8ee}
a{color:#60a5fa}h1{margin:0 0 10px}h2{margin:26px 0 8px;font-size:17px}
table{border-collapse:collapse;width:100%;font-size:13px}td,th{border:1px solid #262c36;padding:5px 7px;text-align:left;vertical-align:top}
th{background:#161b22}button{background:#2563eb;color:#fff;border:0;border-radius:6px;padding:4px 10px;cursor:pointer;margin:1px}
.muted{color:#9aa3b2}.err{color:#f87171;max-width:380px;word-break:break-word}.ok{color:#4ade80}.flash{background:#14532d;padding:8px 12px;border-radius:6px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:20px}@media(max-width:800px){.grid{grid-template-columns:1fr}}
</style></head><body>
<h1>DevPulse Admin</h1>${flash}
<div>${btn("jobs/generate", {}, "▶ Chạy generate ngay")} <a href="/" target="_blank">Xem blog</a> · <a href="/auth/youtube">Kết nối YouTube</a> · <a href="/auth/tiktok">Kết nối TikTok</a></div>
<h2>Bài theo trạng thái</h2>${table(byStatus, ["status", "n"])}
<h2>20 bài gần nhất</h2>${table(posts, ["id", "title", "status", "publications", "actions"], {
    title: (r) =>
      `${r.status === "published" ? `<a href="/p/${esc(r.slug)}" target="_blank">${esc(r.title)}</a>` : esc(r.title)}<div class="muted">${esc(r.kind)} · ${esc(r.created_at)}</div>${r.error ? `<div class="err">${esc(r.error)}</div>` : ""}`,
    publications: (r) =>
      (pubsByPost.get(Number(r.id)) ?? [])
        .map(
          (p) =>
            `<div><span class="${p.status === "ok" ? "ok" : "err"}">${esc(p.platform)}: ${esc(p.status)}</span>${p.url ? ` <a href="${esc(p.url)}" target="_blank" rel="noopener">↗</a>` : ""}${p.error ? `<div class="err">${esc(p.error)}</div>` : ""}</div>`,
        )
        .join("") || `<span class="muted">—</span>`,
    actions: (r) =>
      [
        r.status === "review"
          ? btn("jobs/action", { postId: Number(r.id), action: "approve" }, "Duyệt") +
            btn("jobs/action", { postId: Number(r.id), action: "blog_only" }, "Chỉ blog") +
            btn("jobs/action", { postId: Number(r.id), action: "reject" }, "Bỏ")
          : "",
        r.status === "published" || r.status === "failed" || r.status === "approved"
          ? btn("jobs/publish", { postId: Number(r.id) }, "Đăng lại phần lỗi")
          : "",
      ].join(""),
  })}
<div class="grid"><div><h2>Click affiliate 7 ngày – theo link</h2>${table(clicksByLink, ["link_slug", "clicks"])}</div>
<div><h2>Click affiliate 7 ngày – theo bài</h2>${table(clicksByPost, ["post_slug", "clicks"])}</div></div>
<h2>Jobs gần đây</h2>${table(jobs, ["id", "type", "payload", "status", "error", "created_at", "finished_at"], {
    error: (r) => (r.error ? `<span class="err">${esc(r.error)}</span>` : ""),
  })}
</body></html>`;
  return c.html(html);
});

const postIdOf = async (c: Context) => {
  const body = await c.req.parseBody();
  const id = Number(body.postId);
  return { id: Number.isInteger(id) && id > 0 ? id : null, body };
};

const done = (c: Context, jobId: number) =>
  c.req.header("accept")?.includes("application/json") ? c.json({ jobId }) : c.redirect(`/admin?ok=${jobId}`, 303);

admin.post("/jobs/generate", (c) => done(c, enqueueJob("generate", {})));

admin.post("/jobs/publish", async (c) => {
  const { id } = await postIdOf(c);
  if (!id) return c.text("postId không hợp lệ", 400);
  return done(c, enqueueJob("publish", { postId: id }));
});

admin.post("/jobs/action", async (c) => {
  const { id, body } = await postIdOf(c);
  const action = String(body.action ?? "");
  if (!id || !["approve", "blog_only", "reject"].includes(action)) return c.text("Tham số không hợp lệ", 400);
  return done(c, enqueueJob("action", { postId: id, action }));
});

admin.get("/stats.json", (c) =>
  c.json({
    posts: all("SELECT status, COUNT(*) AS n FROM posts GROUP BY status"),
    clicks7d: all(
      "SELECT link_slug, COUNT(*) AS clicks FROM clicks WHERE created_at >= datetime('now','-7 days') GROUP BY link_slug",
    ),
    jobs: all("SELECT id, type, status, error, created_at FROM jobs ORDER BY id DESC LIMIT 15"),
  }),
);
