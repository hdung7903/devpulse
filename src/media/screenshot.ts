import fs from "node:fs/promises";
import path from "node:path";
import { log } from "../log.js";
import { esc, fontCss, FONT_STACK, renderHtml, withBrowser } from "./browser.js";
import { run } from "./tts.js";
import { safeFetch } from "../net/safeFetch.js";

const MAX_H = 4000;
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";

/** Ẩn header, banner đăng ký, footer của GitHub để ảnh sạch. */
const GITHUB_CLEAN_CSS = `
  header.AppHeader, .js-header-wrapper, .Header, .footer, footer, .js-notification-shelf,
  .flash-full, .signup-prompt, [data-testid="signup-prompt"], .js-cookie-consent-banner,
  #repository-container-header nav, .UnderlineNav, react-partial[partial-name="repos-overview"] .types__StyledButton,
  .BorderGrid-cell:has(.hide-sm.hide-md), nav[aria-label="Repository"] { display:none !important; }
  body { background:#0d1117 !important; }
`;

// Viewport hẹp (layout mobile của GitHub, README rộng hết khung) + scale 1.4 để chữ to, dễ đọc trên video dọc.
const REPO_VW = 760;
const REPO_SCALE = 1.4;

async function captureRepo(url: string, outPath: string): Promise<string> {
  return withBrowser(async (b) => {
    const ctx = await b.newContext({
      viewport: { width: REPO_VW, height: 1400 },
      deviceScaleFactor: REPO_SCALE,
      colorScheme: "dark",
      userAgent: UA,
      locale: "en-US",
    });
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
    await page.addStyleTag({ content: GITHUB_CLEAN_CSS });

    // Ẩn bảng danh sách file (nhàm chán), giữ phần tên repo/mô tả + README.
    // Dùng chuỗi để tránh helper __name do tsx/esbuild chèn vào hàm trong page.evaluate.
    const box = (await page.evaluate(`(() => {
      const table = document.querySelector('table[aria-labelledby="folders-and-files"]');
      if (table) {
        let el = table.parentElement;
        if (el && el.parentElement && el.parentElement.getBoundingClientRect().height < 1500) el = el.parentElement;
        if (el) el.style.display = "none";
      }
      const header = document.querySelector("header");
      const top = header ? header.getBoundingClientRect().bottom + window.scrollY : 0;
      const readme = document.querySelector("article.markdown-body") || document.querySelector("#readme");
      const pageH = document.documentElement.scrollHeight;
      const end = readme ? readme.getBoundingClientRect().bottom + window.scrollY : pageH;
      return { top: top, end: Math.min(end, pageH) };
    })()`)) as { top: number; end: number };
    await page.waitForTimeout(500);
    const maxCss = Math.floor(MAX_H / REPO_SCALE);
    const height = Math.max(600, Math.min(maxCss, box.end - box.top));
    await page.screenshot({
      path: outPath,
      fullPage: true,
      clip: { x: 0, y: box.top, width: REPO_VW, height },
    });
    return outPath;
  });
}

/** Nhận diện định dạng ảnh bằng magic bytes -> demuxer ffmpeg tương ứng (không để ffmpeg tự dò). */
function imageDemuxer(buf: Buffer): string | null {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png_pipe";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg_pipe";
  if (buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") return "webp_pipe";
  if (buf.toString("latin1", 0, 4) === "GIF8") return "gif";
  return null;
}

async function downloadImage(url: string, outPath: string): Promise<string> {
  // og:image do trang bên ngoài khai báo -> safeFetch (chặn IP nội bộ, tối đa 10MB).
  const res = await safeFetch(url, { maxBytes: 10_000_000, accept: "image/*" });
  if (res.status < 200 || res.status >= 300) throw new Error(`og:image HTTP ${res.status}`);
  const buf = res.body;
  if (buf.length < 2000) throw new Error("og:image quá nhỏ");
  const demuxer = imageDemuxer(buf);
  if (!demuxer) throw new Error("og:image không phải PNG/JPEG/WebP/GIF");
  const tmp = `${outPath}.src`;
  await fs.writeFile(tmp, buf);
  try {
    const [w] = (await run("ffprobe", ["-v", "error", "-protocol_whitelist", "file", "-f", demuxer, "-select_streams", "v:0",
      "-show_entries", "stream=width", "-of", "csv=p=0", tmp])).trim().split(/\s+/).map(Number);
    if (!w || w < 400) throw new Error(`og:image quá nhỏ (rộng ${w || "?"}px)`);
    // Chuyển sang PNG, giới hạn chiều rộng 1600.
    await run("ffmpeg", ["-y", "-v", "error", "-protocol_whitelist", "file", "-f", demuxer, "-i", tmp,
      "-frames:v", "1", "-vf", "scale='min(1600,iw)':-2", outPath]);
  } finally {
    await fs.rm(tmp, { force: true });
  }
  return outPath;
}

function titleCardHtml(title: string, host: string) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
${fontCss()}
*{margin:0;box-sizing:border-box}
body{width:1200px;height:630px;font-family:${FONT_STACK};color:#fff;
  background:radial-gradient(circle at 15% 20%,#4f46e5 0,transparent 45%),radial-gradient(circle at 85% 80%,#db2777 0,transparent 45%),#0b1020;
  display:flex;flex-direction:column;justify-content:center;padding:70px 80px;}
.k{font-weight:700;font-size:26px;letter-spacing:3px;color:#a5b4fc;text-transform:uppercase;margin-bottom:28px}
h1{font-weight:800;font-size:58px;line-height:1.18;display:-webkit-box;-webkit-line-clamp:5;-webkit-box-orient:vertical;overflow:hidden}
.h{margin-top:36px;font-weight:500;font-size:26px;color:#cbd5e1}
</style></head><body><div class="k">DevPulse · Tin công nghệ</div><h1>${esc(title)}</h1><div class="h">${esc(host)}</div></body></html>`;
}

/**
 * Ảnh bìa cho blog + video.
 * - repo: chụp trang GitHub (tiêu đề + README), rộng 1080, cao tối đa 4000px.
 * - news: tải og:image; không có thì render thẻ tiêu đề.
 */
export async function captureCover(
  p: { kind: "repo" | "news"; source_url: string; title: string },
  ogImage: string | undefined,
  outPath: string,
): Promise<string | null> {
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  try {
    if (p.kind === "repo" && /^https:\/\/github\.com\//.test(p.source_url)) {
      return await captureRepo(p.source_url, outPath);
    }
    if (ogImage) {
      try {
        return await downloadImage(ogImage, outPath);
      } catch (e) {
        log.warn(`Không tải được og:image (${(e as Error).message}), dùng thẻ tiêu đề`);
      }
    }
    let host = "";
    try {
      host = new URL(p.source_url).hostname.replace(/^www\./, "");
    } catch {
      /* ignore */
    }
    return await renderHtml(titleCardHtml(p.title, host), 1200, 630, outPath);
  } catch (e) {
    log.warn(`captureCover lỗi: ${(e as Error).message}`);
    return null;
  }
}
