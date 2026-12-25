import { z } from "zod";
import path from "node:path";

const bool = z
  .string()
  .optional()
  .transform((v) => v === "1" || v?.toLowerCase() === "true");

const schema = z.object({
  PORT: z.coerce.number().default(3000),
  PUBLIC_URL: z.string().default("http://localhost:3000"),
  DATA_DIR: z.string().default("./data"),
  TZ: z.string().default("Asia/Ho_Chi_Minh"),
  ADMIN_TOKEN: z.string().default(""),

  // Lịch chạy (cron, theo TZ). Để trống = tắt.
  CRON_GENERATE: z.string().default("0 7,17 * * *"),
  POSTS_PER_RUN: z.coerce.number().default(3),
  AUTO_APPROVE: bool,

  // Nguồn
  GITHUB_TRENDING_SINCE: z.enum(["daily", "weekly"]).default("daily"),
  RSS_FEEDS: z
    .string()
    .default(
      "https://www.theverge.com/rss/tech/index.xml,https://techcrunch.com/feed/,https://github.blog/feed/",
    ),

  // Claude
  ANTHROPIC_API_KEY: z.string().optional(),
  CLAUDE_MODEL: z.string().default("claude-opus-5-5"),

  // TTS: danh sách provider theo thứ tự thử, ví dụ "edge,piper"
  TTS_PROVIDERS: z.string().default("piper"),
  EDGE_VOICE: z.string().default("vi-VN-NamMinhNeural"),
  EDGE_RATE: z.string().default("+8%"),
  PIPER_MODEL: z.string().default("./assets/piper/vi_VN-vais1000-medium.onnx"),
  PIPER_LENGTH_SCALE: z.string().default("0.95"),
  PYTHON_BIN: z.string().default("python3"),
  TTS_HTTP_URL: z.string().optional(), // server TTS tự host khác (VieNeu, F5...) – POST {text} -> audio/wav

  CHROMIUM_PATH: z.string().optional(),

  // Telegram duyệt bài
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_ADMIN_CHAT_ID: z.string().optional(),

  // Facebook Page
  FB_PAGE_ID: z.string().optional(),
  FB_PAGE_TOKEN: z.string().optional(),
  FB_GRAPH_VERSION: z.string().default("v23.0"),

  // YouTube
  YT_CLIENT_ID: z.string().optional(),
  YT_CLIENT_SECRET: z.string().optional(),
  YT_PRIVACY: z.enum(["public", "unlisted", "private"]).default("public"),

  // TikTok
  TIKTOK_CLIENT_KEY: z.string().optional(),
  TIKTOK_CLIENT_SECRET: z.string().optional(),
  TIKTOK_MODE: z.enum(["direct", "inbox"]).default("inbox"),
  TIKTOK_PRIVACY: z.string().default("SELF_ONLY"),
});

const parsed = schema.parse(process.env);

export const config = {
  ...parsed,
  DATA_DIR: path.resolve(parsed.DATA_DIR),
  MEDIA_DIR: path.resolve(parsed.DATA_DIR, "media"),
  PUBLIC_URL: parsed.PUBLIC_URL.replace(/\/$/, ""),
};

export const enabled = {
  claude: !!config.ANTHROPIC_API_KEY,
  telegram: !!(config.TELEGRAM_BOT_TOKEN && config.TELEGRAM_ADMIN_CHAT_ID),
  facebook: !!(config.FB_PAGE_ID && config.FB_PAGE_TOKEN),
  youtube: !!(config.YT_CLIENT_ID && config.YT_CLIENT_SECRET),
  tiktok: !!(config.TIKTOK_CLIENT_KEY && config.TIKTOK_CLIENT_SECRET),
};
