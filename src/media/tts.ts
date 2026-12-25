import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../config.js";
import { log } from "../log.js";

export type Segment = { text: string; start: number; end: number };

const SAMPLE_RATE = 24000;
const GAP = 0.25; // giây im lặng giữa các câu

export class TimeoutError extends Error {}

/** Chạy tiến trình không qua shell (tránh injection). Trả stdout. */
export function run(
  cmd: string,
  args: string[],
  opts: { input?: string; timeoutMs?: number } = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    let settled = false;
    const timeoutMs = opts.timeoutMs ?? 120_000;
    // Hết giờ: reject ngay, không chờ 'close' (tiến trình con của cmd có thể còn giữ pipe → chờ mãi).
    const timer = setTimeout(() => {
      settled = true;
      p.kill("SIGKILL");
      reject(new TimeoutError(`${path.basename(cmd)} quá thời gian ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", (e) => {
      clearTimeout(timer);
      if (!settled) reject(e);
      settled = true;
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      if (code === 0) resolve(out);
      else reject(new Error(`${path.basename(cmd)} thoát với mã ${code}: ${err.trim().slice(-500)}`));
    });
    if (opts.input !== undefined) p.stdin.end(opts.input);
    else p.stdin.end();
  });
}

export async function probeDuration(file: string): Promise<number> {
  const out = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  const d = Number(out.trim());
  if (!Number.isFinite(d)) throw new Error(`Không đo được thời lượng ${file}`);
  return d;
}

/** Chuẩn hoá về wav mono 24 kHz, cắt im lặng đầu/cuối. */
async function normalize(input: string, output: string) {
  await run("ffmpeg", [
    "-y", "-v", "error", "-i", input,
    "-af",
    "silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse",
    "-ac", "1", "-ar", String(SAMPLE_RATE), "-c:a", "pcm_s16le", output,
  ]);
}

type Provider = (text: string, outWav: string, tmpBase: string) => Promise<void>;

const providers: Record<string, Provider> = {
  async edge(text, outWav, tmpBase) {
    const mp3 = `${tmpBase}.edge.mp3`;
    await run(
      config.PYTHON_BIN,
      ["-m", "edge_tts", `--voice=${config.EDGE_VOICE}`, `--rate=${config.EDGE_RATE}`, `--text=${text}`, `--write-media=${mp3}`],
      { timeoutMs: 60_000 },
    );
    const st = await fs.stat(mp3);
    if (st.size < 1000) throw new Error("edge-tts trả về file rỗng");
    await normalize(mp3, outWav);
  },

  async piper(text, outWav, tmpBase) {
    const raw = `${tmpBase}.piper.wav`;
    await run(
      config.PYTHON_BIN,
      ["-m", "piper", "-m", path.resolve(config.PIPER_MODEL), "--length-scale", config.PIPER_LENGTH_SCALE, "-f", raw],
      { input: text, timeoutMs: 60_000 },
    );
    await normalize(raw, outWav);
  },

  async http(text, outWav, tmpBase) {
    if (!config.TTS_HTTP_URL) throw new Error("Chưa cấu hình TTS_HTTP_URL");
    const res = await fetch(config.TTS_HTTP_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
    const raw = `${tmpBase}.http.audio`;
    await fs.writeFile(raw, Buffer.from(await res.arrayBuffer()));
    await normalize(raw, outWav);
  },
};

async function synthWith(name: string, sentences: string[], dir: string): Promise<string[]> {
  const fn = providers[name];
  if (!fn) throw new Error(`TTS provider không tồn tại: ${name}`);
  const files: string[] = [];
  for (let i = 0; i < sentences.length; i++) {
    const out = path.join(dir, `s${String(i).padStart(3, "0")}.wav`);
    const tmpBase = path.join(dir, `s${i}`);
    try {
      await fn(sentences[i], out, tmpBase);
    } catch (e) {
      // Treo tới timeout thì thử lại gần như chắc cũng treo: đổi provider luôn thay vì mất thêm 1 timeout nữa.
      if (e instanceof TimeoutError) throw e;
      log.warn(`TTS ${name} lỗi câu ${i}, thử lại: ${(e as Error).message}`);
      await new Promise((r) => setTimeout(r, 1500));
      await fn(sentences[i], out, tmpBase); // lỗi lần 2 -> ném ra để đổi provider
    }
    files.push(out);
  }
  return files;
}

/**
 * Tổng hợp từng câu, ghép thành audio.wav (có khoảng nghỉ giữa câu).
 * Nếu một provider lỗi ở bất kỳ câu nào thì làm lại TOÀN BỘ bằng provider kế tiếp (giữ cùng giọng).
 */
export async function synthesize(
  sentences: string[],
  outDir: string,
): Promise<{ audioPath: string; segments: Segment[]; duration: number; provider: string }> {
  const clean = sentences.map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (!clean.length) throw new Error("Kịch bản rỗng");
  await fs.mkdir(outDir, { recursive: true });
  const work = await fs.mkdtemp(path.join(outDir, "tts-"));

  const names = config.TTS_PROVIDERS.split(",").map((s) => s.trim()).filter(Boolean);
  let files: string[] | null = null;
  let used = "";
  const errors: string[] = [];
  for (const name of names) {
    try {
      files = await synthWith(name, clean, work);
      used = name;
      break;
    } catch (e) {
      errors.push(`${name}: ${(e as Error).message}`);
      log.warn(`TTS provider ${name} thất bại, chuyển provider kế tiếp`);
    }
  }
  if (!files) {
    await fs.rm(work, { recursive: true, force: true });
    throw new Error(`Mọi TTS provider đều lỗi – ${errors.join(" | ")}`);
  }

  const silence = path.join(work, "gap.wav");
  await run("ffmpeg", [
    "-y", "-v", "error", "-f", "lavfi", "-i", `anullsrc=r=${SAMPLE_RATE}:cl=mono`,
    "-t", String(GAP), "-c:a", "pcm_s16le", silence,
  ]);

  const segments: Segment[] = [];
  const list: string[] = [];
  let t = 0;
  for (let i = 0; i < files.length; i++) {
    const d = await probeDuration(files[i]);
    segments.push({ text: clean[i], start: round(t), end: round(t + d) });
    list.push(`file '${files[i].replace(/'/g, "'\\''")}'`);
    t += d;
    if (i < files.length - 1) {
      list.push(`file '${silence.replace(/'/g, "'\\''")}'`);
      t += GAP;
    }
  }
  const listFile = path.join(work, "list.txt");
  await fs.writeFile(listFile, list.join("\n"));
  const audioPath = path.join(outDir, "audio.wav");
  await run("ffmpeg", ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", listFile, "-c:a", "pcm_s16le", audioPath]);
  const duration = await probeDuration(audioPath);
  await fs.rm(work, { recursive: true, force: true });
  log.info(`TTS xong bằng ${used}: ${clean.length} câu, ${duration.toFixed(1)}s`);
  return { audioPath, segments, duration, provider: used };
}

const round = (n: number) => Math.round(n * 1000) / 1000;
