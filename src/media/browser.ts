import { chromium, type Browser } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";

const FONT_DIR = path.resolve("assets/templates/fonts");

function executablePath(): string | undefined {
  if (config.CHROMIUM_PATH) return config.CHROMIUM_PATH;
  try {
    const p = chromium.executablePath();
    if (p && fs.existsSync(p)) return p;
  } catch {
    /* playwright chưa cài browser */
  }
  for (const p of ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"]) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

/** Mở chromium, chạy fn, luôn đóng browser kể cả khi lỗi. */
export async function withBrowser<T>(fn: (b: Browser) => Promise<T>): Promise<T> {
  const browser = await chromium.launch({
    executablePath: executablePath(),
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
  });
  try {
    return await fn(browser);
  } finally {
    await browser.close().catch(() => {});
  }
}

let fontCssCache: string | null = null;
/** @font-face Be Vietnam Pro nhúng base64 (setContent không tải được file://). */
export function fontCss(): string {
  if (fontCssCache !== null) return fontCssCache;
  const faces: [string, number][] = [
    ["BeVietnamPro-Medium.ttf", 500],
    ["BeVietnamPro-Bold.ttf", 700],
    ["BeVietnamPro-ExtraBold.ttf", 800],
  ];
  fontCssCache = faces
    .filter(([f]) => fs.existsSync(path.join(FONT_DIR, f)))
    .map(([f, w]) => {
      const b64 = fs.readFileSync(path.join(FONT_DIR, f)).toString("base64");
      return `@font-face{font-family:"Be Vietnam Pro";font-weight:${w};src:url(data:font/ttf;base64,${b64}) format("truetype");}`;
    })
    .join("\n");
  return fontCssCache;
}

export const FONT_STACK = `"Be Vietnam Pro","Noto Sans","DejaVu Sans",sans-serif`;
export const fontsDir = () => FONT_DIR;

/** Render HTML thành PNG kích thước cố định. */
export async function renderHtml(html: string, width: number, height: number, outPath: string, transparent = false) {
  await withBrowser(async (b) => {
    const page = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: outPath, omitBackground: transparent });
  });
  return outPath;
}

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
