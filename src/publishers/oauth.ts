import { Hono } from "hono";
import crypto from "node:crypto";
import { config, enabled } from "../config.js";
import { kvGet, kvSet } from "../db.js";
import { saveTikTokTokens } from "./tiktok.js";

export const oauthRoutes = new Hono();

const page = (title: string, msg: string) =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title>
<body style="font-family:system-ui;max-width:520px;margin:15vh auto;text-align:center">
<h1>${title}</h1><p>${msg}</p></body>`;

function checkAdmin(token: string | undefined) {
  if (!config.ADMIN_TOKEN) return false;
  const a = Buffer.from(token ?? "");
  const b = Buffer.from(config.ADMIN_TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

type State = { value: string; verifier?: string; exp: number };

function newState(key: string, verifier?: string) {
  const value = crypto.randomBytes(24).toString("hex");
  kvSet(key, { value, verifier, exp: Date.now() + 10 * 60_000 } satisfies State);
  return value;
}

function takeState(key: string, value: string | undefined): State | null {
  const s = kvGet<State>(key);
  kvSet(key, null);
  if (!s || !value || s.value !== value || s.exp < Date.now()) return null;
  return s;
}

const escape = (s: string) => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);

// ---------- YouTube ----------
const ytRedirect = () => `${config.PUBLIC_URL}/auth/youtube/callback`;

oauthRoutes.get("/youtube", (c) => {
  if (!checkAdmin(c.req.query("token"))) return c.text("Forbidden", 403);
  if (!enabled.youtube) return c.html(page("YouTube chưa cấu hình", "Thiếu YT_CLIENT_ID / YT_CLIENT_SECRET."), 400);
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.YT_CLIENT_ID!,
    redirect_uri: ytRedirect(),
    response_type: "code",
    scope: "https://www.googleapis.com/auth/youtube.upload",
    access_type: "offline",
    prompt: "consent",
    state: newState("oauth_state_yt"),
  }).toString();
  return c.redirect(url.toString());
});

oauthRoutes.get("/youtube/callback", async (c) => {
  if (!takeState("oauth_state_yt", c.req.query("state"))) return c.html(page("Lỗi", "State không hợp lệ hoặc hết hạn."), 400);
  const code = c.req.query("code");
  if (!code) return c.html(page("Lỗi", escape(c.req.query("error") ?? "Thiếu code")), 400);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      code,
      client_id: config.YT_CLIENT_ID!,
      client_secret: config.YT_CLIENT_SECRET!,
      redirect_uri: ytRedirect(),
      grant_type: "authorization_code",
    }),
  });
  const d: any = await res.json();
  if (!res.ok || !d.refresh_token) {
    return c.html(page("Lỗi", escape(d.error_description ?? d.error ?? "Không nhận được refresh_token")), 400);
  }
  kvSet("yt_tokens", {
    access_token: d.access_token,
    refresh_token: d.refresh_token,
    expires_at: Date.now() + d.expires_in * 1000,
  });
  return c.html(page("Đã kết nối YouTube ✅", "Có thể đóng tab này."));
});

// ---------- TikTok ----------
const ttRedirect = () => `${config.PUBLIC_URL}/auth/tiktok/callback`;

oauthRoutes.get("/tiktok", (c) => {
  if (!checkAdmin(c.req.query("token"))) return c.text("Forbidden", 403);
  if (!enabled.tiktok) return c.html(page("TikTok chưa cấu hình", "Thiếu TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET."), 400);
  const verifier = crypto.randomBytes(48).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const url = new URL("https://www.tiktok.com/v2/auth/authorize/");
  url.search = new URLSearchParams({
    client_key: config.TIKTOK_CLIENT_KEY!,
    response_type: "code",
    scope: "user.info.basic,video.upload,video.publish",
    redirect_uri: ttRedirect(),
    state: newState("oauth_state_tt", verifier),
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  return c.redirect(url.toString());
});

oauthRoutes.get("/tiktok/callback", async (c) => {
  const st = takeState("oauth_state_tt", c.req.query("state"));
  if (!st) return c.html(page("Lỗi", "State không hợp lệ hoặc hết hạn."), 400);
  const code = c.req.query("code");
  if (!code) return c.html(page("Lỗi", escape(c.req.query("error_description") ?? "Thiếu code")), 400);
  const res = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_key: config.TIKTOK_CLIENT_KEY!,
      client_secret: config.TIKTOK_CLIENT_SECRET!,
      code,
      grant_type: "authorization_code",
      redirect_uri: ttRedirect(),
      code_verifier: st.verifier ?? "",
    }),
  });
  const d: any = await res.json();
  if (!res.ok || d.error || !d.refresh_token) {
    return c.html(page("Lỗi", escape(d.error_description ?? d.error ?? `HTTP ${res.status}`)), 400);
  }
  saveTikTokTokens(d);
  return c.html(page("Đã kết nối TikTok ✅", "Có thể đóng tab này."));
});
