import fs from "node:fs/promises";
import path from "node:path";
import type { Post } from "../db.js";
import { log } from "../log.js";
import { esc, fontCss, FONT_STACK, fontsDir, renderHtml } from "./browser.js";
import { run, synthesize, type Segment } from "./tts.js";

const W = 1080;
const H = 1920;
const FPS = 30;
const PAD = 0.6; // giây đệm đầu/cuối
// "Cửa sổ" hiển thị ảnh repo/tin ở giữa khung
const WIN = { x: 60, y: 520, w: 960, h: 860, r: 28 };
const SUB_Y = 1440;

function frameCss() {
  return `${fontCss()}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;overflow:hidden;font-family:${FONT_STACK};color:#fff}`;
}

function backgroundHtml(post: Post, hasCover: boolean) {
  const chip = post.kind === "repo" ? "REPO HOT" : "TIN CÔNG NGHỆ";
  const chipColor = post.kind === "repo" ? "#f97316" : "#22d3ee";
  const titleSize = post.title.length > 60 ? 54 : post.title.length > 36 ? 62 : 72;
  return `<!doctype html><html><head><meta charset="utf-8"><style>${frameCss()}
body{background:
  radial-gradient(900px 700px at 0% 0%,rgba(99,102,241,.55),transparent 60%),
  radial-gradient(900px 800px at 100% 100%,rgba(236,72,153,.45),transparent 60%),
  linear-gradient(180deg,#0b1020,#070a14);}
.top{position:absolute;left:60px;right:60px;top:90px;display:flex;align-items:center;justify-content:space-between}
.brand{font-weight:800;font-size:46px;letter-spacing:-1px}
.brand b{color:#818cf8}
.dot{display:inline-block;width:16px;height:16px;border-radius:50%;background:#22c55e;margin-right:14px;box-shadow:0 0 18px #22c55e;vertical-align:middle}
.chip{font-weight:800;font-size:28px;letter-spacing:2px;padding:12px 26px;border-radius:999px;background:${chipColor};color:#0b1020}
h1{position:absolute;left:60px;right:60px;top:200px;height:290px;display:flex;align-items:center;
  font-weight:800;font-size:${titleSize}px;line-height:1.15;letter-spacing:-0.5px;word-break:break-word}
h1 span{display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
.card{position:absolute;left:${WIN.x - 14}px;top:${WIN.y - 14}px;width:${WIN.w + 28}px;height:${WIN.h + 28}px;
  border-radius:${WIN.r + 12}px;background:#141a2e;box-shadow:0 30px 80px rgba(0,0,0,.6)}
.ph{position:absolute;left:${WIN.x}px;top:${WIN.y}px;width:${WIN.w}px;height:${WIN.h}px;border-radius:${WIN.r}px;
  display:${hasCover ? "none" : "flex"};align-items:center;justify-content:center;flex-direction:column;
  background:linear-gradient(135deg,#1e1b4b,#3b0764);font-weight:800;font-size:120px}
.ph small{font-size:36px;font-weight:500;color:#c4b5fd;margin-top:20px}
.foot{position:absolute;left:60px;right:60px;bottom:90px;display:flex;justify-content:space-between;align-items:center;
  font-weight:500;font-size:30px;color:#cbd5e1}
.foot b{font-weight:700;color:#fff}
</style></head><body>
<div class="top"><div class="brand"><span class="dot"></span>Dev<b>Pulse</b></div><div class="chip">${chip}</div></div>
<h1><span>${esc(post.title)}</span></h1>
<div class="card"></div>
<div class="ph">DP<small>DevPulse</small></div>
<div class="foot"><span>Chi tiết: <b>blog.hdung7903.id.vn</b></span><span>Follow để xem mỗi ngày</span></div>
</body></html>`;
}

/** Lớp phủ trong suốt: viền + bo góc cho cửa sổ (che góc vuông của ảnh). */
function foregroundHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${frameCss()}
body{background:transparent}
.win{position:absolute;left:${WIN.x}px;top:${WIN.y}px;width:${WIN.w}px;height:${WIN.h}px;border-radius:${WIN.r}px;
  box-shadow:0 0 0 14px #141a2e, inset 0 0 0 2px rgba(255,255,255,.12)}
.fade{position:absolute;left:${WIN.x}px;top:${WIN.y + WIN.h - 120}px;width:${WIN.w}px;height:120px;
  border-radius:0 0 ${WIN.r}px ${WIN.r}px;background:linear-gradient(180deg,transparent,rgba(20,26,46,.85))}
</style></head><body><div class="fade"></div><div class="win"></div></body></html>`;
}

// ---------- phụ đề ASS ----------

export function wrap(text: string, max = 30): string[] {
  // Từ dài hơn một dòng (tên repo, identifier…) phải tự cắt, vì WrapStyle 2 không ngắt -> tràn khỏi khung.
  const words = text.split(/\s+/).flatMap((w) => w.match(new RegExp(`.{1,${max}}`, "gu")) ?? []);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if (cur && (cur + " " + w).length > max) {
      lines.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Text thường -> text ASS: bỏ {} (override block), chèn ZWSP sau "\\" để "\\n", "\\N", "\\h" không thành lệnh. */
const assText = (s: string) => s.replace(/[{}]/g, "").replace(/\\/g, "\\\u200B");

/** Chia mỗi câu thành các cụm ≤ 2 dòng, thời gian chia theo số ký tự. */
function captionEvents(segments: Segment[]) {
  const events: { start: number; end: number; text: string }[] = [];
  for (const seg of segments) {
    const lines = wrap(seg.text);
    const chunks: string[][] = [];
    for (let i = 0; i < lines.length; i += 2) chunks.push(lines.slice(i, i + 2));
    const total = chunks.reduce((n, c) => n + c.join(" ").length, 0) || 1;
    let t = seg.start;
    for (const c of chunks) {
      const d = ((seg.end - seg.start) * c.join(" ").length) / total;
      events.push({ start: t + PAD, end: t + d + PAD, text: c.map(assText).join("\\N") });
      t += d;
    }
  }
  return events;
}

const assTime = (s: number) => {
  const cs = Math.max(0, Math.round(s * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const sec = Math.floor((cs % 6000) / 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
};

export function buildAss(segments: Segment[]) {
  const events = captionEvents(segments)
    .map(
      (e) =>
        `Dialogue: 0,${assTime(e.start)},${assTime(e.end)},Cap,,0,0,0,,{\\an8\\pos(${W / 2},${SUB_Y})\\fad(80,60)}${e.text}`,
    )
    .join("\n");
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,Be Vietnam Pro ExtraBold,66,&H00FFFFFF,&H00FFFFFF,&H00000000,&H96000000,1,0,0,0,100,100,0,0,1,5,2,8,60,60,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events}
`;
}

/** Escape đường dẫn cho tham số filter của ffmpeg. */
const ffPath = (p: string) => p.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");

async function imageSize(file: string) {
  const out = await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file]);
  const [w, h] = out.trim().split(",").map(Number);
  return { w, h };
}

/**
 * Dựng video dọc 1080x1920: khung nền + ảnh (cuộn dọc nếu ảnh cao, Ken Burns nếu ảnh ngang)
 * + giọng đọc + phụ đề burn-in. Trả về đường dẫn mp4 tuyệt đối.
 */
export async function renderVideo(post: Post, opts: { coverPath: string | null; outDir: string }): Promise<string> {
  const started = Date.now();
  const outDir = path.resolve(opts.outDir);
  await fs.mkdir(outDir, { recursive: true });

  let script: string[];
  try {
    script = JSON.parse(post.video_script);
  } catch {
    script = post.video_script.split(/(?<=[.!?])\s+/);
  }
  if (!Array.isArray(script) || !script.length) throw new Error("video_script rỗng");

  const { audioPath, segments, duration } = await synthesize(script, outDir);
  const T = Math.round((duration + PAD * 2) * 100) / 100;

  const coverPath = opts.coverPath ? path.resolve(opts.coverPath) : null;
  const hasCover = !!coverPath && (await fs.stat(coverPath).then(() => true, () => false));

  const bg = path.join(outDir, "frame-bg.png");
  const fg = path.join(outDir, "frame-fg.png");
  await renderHtml(backgroundHtml(post, hasCover), W, H, bg);
  await renderHtml(foregroundHtml(), W, H, fg, true);

  const subs = path.join(outDir, "subs.ass");
  await fs.writeFile(subs, buildAss(segments));

  const args = ["-y", "-v", "error", "-loop", "1", "-framerate", String(FPS), "-i", bg];
  let filter: string;
  if (hasCover) {
    const { w, h } = await imageSize(coverPath!);
    const scaledH = Math.round((h * WIN.w) / w);
    args.push("-loop", "1", "-framerate", String(FPS), "-i", coverPath!);
    let cover: string;
    if (scaledH > WIN.h * 1.15) {
      // Ảnh cao: cuộn từ trên xuống, giữ yên 1s đầu và 1s cuối.
      const travel = `(ih-${WIN.h})`;
      const prog = `min(max((t-${PAD + 1})/${Math.max(1, T - PAD * 2 - 2)},0),1)`;
      cover = `[1:v]scale=${WIN.w}:-2,crop=${WIN.w}:${WIN.h}:0:'${travel}*${prog}',setsar=1[cv]`;
    } else {
      const frames = Math.ceil(T * FPS);
      const zoom =
        `zoompan=z='min(1+0.08*on/${frames},1.08)':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'` +
        `:s=${WIN.w}x${WIN.h}:fps=${FPS},setsar=1[cv]`;
      if (scaledH < WIN.h * 0.85) {
        // Ảnh rất ngang (og:image 1.91:1 thường có chữ): giữ nguyên khung hình, nền là bản mờ của chính ảnh.
        cover =
          `[1:v]split[c1][c2];` +
          `[c1]scale=${WIN.w}:${WIN.h}:force_original_aspect_ratio=increase,crop=${WIN.w}:${WIN.h},boxblur=24:2,eq=brightness=-0.12[blur];` +
          `[c2]scale=${WIN.w - 40}:-2[fit];` +
          `[blur][fit]overlay=(W-w)/2:(H-h)/2,scale=${WIN.w * 2}:${WIN.h * 2},${zoom}`;
      } else {
        // Ảnh gần vuông: phủ kín cửa sổ rồi zoom chậm (Ken Burns).
        cover =
          `[1:v]scale=${WIN.w * 2}:${WIN.h * 2}:force_original_aspect_ratio=increase,crop=${WIN.w * 2}:${WIN.h * 2},${zoom}`;
      }
    }
    args.push("-loop", "1", "-framerate", String(FPS), "-i", fg);
    filter = `${cover};[0:v][cv]overlay=${WIN.x}:${WIN.y}[a];[a][2:v]overlay=0:0`;
    args.push("-i", audioPath);
    filter += `,subtitles='${ffPath(subs)}':fontsdir='${ffPath(fontsDir())}',format=yuv420p[v];`;
    filter += `[3:a]adelay=${PAD * 1000},apad[aud]`;
  } else {
    args.push("-loop", "1", "-framerate", String(FPS), "-i", fg, "-i", audioPath);
    filter =
      `[0:v][1:v]overlay=0:0,subtitles='${ffPath(subs)}':fontsdir='${ffPath(fontsDir())}',format=yuv420p[v];` +
      `[2:a]adelay=${PAD * 1000},apad[aud]`;
  }

  const out = path.join(outDir, "video.mp4");
  args.push(
    "-filter_complex", filter,
    "-map", "[v]", "-map", "[aud]",
    "-t", String(T), "-r", String(FPS),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-threads", "4",
    "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2",
    "-movflags", "+faststart",
    out,
  );
  await run("ffmpeg", args, { timeoutMs: 15 * 60_000 });
  await fs.rm(audioPath, { force: true });
  log.info(`Render video xong (${T.toFixed(1)}s) trong ${((Date.now() - started) / 1000).toFixed(1)}s: ${out}`);
  return out;
}
