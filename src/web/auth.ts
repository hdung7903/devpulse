import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "../config.js";

export const ADMIN_COOKIE = "dp_admin";

function safeEq(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** So token người dùng đưa vào với ADMIN_TOKEN (fail-closed khi ADMIN_TOKEN rỗng). */
export function tokenOk(t: string | undefined | null): boolean {
  return !!config.ADMIN_TOKEN && !!t && safeEq(t, config.ADMIN_TOKEN);
}

/** Cookie chứa HMAC của token chứ không chứa token gốc; đổi ADMIN_TOKEN là mọi phiên hết hiệu lực. */
const sessionValue = () => createHmac("sha256", config.ADMIN_TOKEN).update("devpulse-admin-session-v1").digest("hex");

export function isAdminRequest(c: Context): boolean {
  if (!config.ADMIN_TOKEN) return false;
  const bearer = c.req.header("authorization")?.replace(/^Bearer\s+/i, "");
  if (tokenOk(bearer)) return true;
  const cookie = getCookie(c, ADMIN_COOKIE);
  return !!cookie && safeEq(cookie, sessionValue());
}

export function setAdminCookie(c: Context) {
  setCookie(c, ADMIN_COOKIE, sessionValue(), {
    httpOnly: true,
    sameSite: "Strict",
    secure: config.PUBLIC_URL.startsWith("https"),
    path: "/", // cần cho cả /admin, /auth/* và xem trước /media của bài chưa đăng
    maxAge: 30 * 24 * 3600,
  });
}
