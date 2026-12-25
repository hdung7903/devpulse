import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

fs.mkdirSync(config.MEDIA_DIR, { recursive: true });

export const db = new Database(path.join(config.DATA_DIR, "devpulse.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.pragma("busy_timeout = 5000"); // web + worker cùng mở DB

db.exec(`
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,          -- github | hn | rss
  kind TEXT NOT NULL,            -- repo | news
  external_id TEXT NOT NULL UNIQUE,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT,
  meta TEXT,                     -- JSON: stars, language, points...
  score REAL,
  status TEXT NOT NULL DEFAULT 'new', -- new | picked | skipped
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY,
  item_id INTEGER REFERENCES items(id),
  slug TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  excerpt TEXT NOT NULL,
  body_md TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]',
  source_url TEXT NOT NULL,
  cover_path TEXT,
  social_caption TEXT NOT NULL,
  video_script TEXT NOT NULL,
  video_path TEXT,
  self_hostable INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft', -- draft | review | approved | published | rejected | failed
  error TEXT,
  tg_message_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  published_at TEXT
);

CREATE TABLE IF NOT EXISTS publications (
  id INTEGER PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,        -- blog | facebook | facebook_reel | youtube | tiktok
  status TEXT NOT NULL,          -- ok | failed | skipped
  external_id TEXT,
  url TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(post_id, platform)
);

CREATE TABLE IF NOT EXISTS clicks (
  id INTEGER PRIMARY KEY,
  link_slug TEXT NOT NULL,
  post_slug TEXT,
  referer TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY,
  type TEXT NOT NULL,            -- generate | collect | publish | render
  payload TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'queued', -- queued | running | done | failed
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);

// Migration nhẹ: cột mới cho DB đã tồn tại.
function addColumn(table: string, col: string, ddl: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
}
addColumn("jobs", "attempts", "attempts INTEGER NOT NULL DEFAULT 0");

/**
 * Chỉ bài đã được duyệt mới được "đăng lại": đang approved/published, hoặc failed ở bước đăng
 * (đã có dòng publications). Bài hỏng lúc tạo (chưa ai duyệt) không được đăng thẳng.
 */
export function canRepublish(postId: number): boolean {
  const p = db.prepare("SELECT status FROM posts WHERE id = ?").get(postId) as { status: string } | undefined;
  if (!p) return false;
  if (p.status === "approved" || p.status === "published") return true;
  if (p.status !== "failed") return false;
  return !!db.prepare("SELECT 1 FROM publications WHERE post_id = ? LIMIT 1").get(postId);
}

export function kvGet<T>(key: string): T | undefined {
  const row = db.prepare("SELECT value FROM kv WHERE key = ?").get(key) as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as T) : undefined;
}

export function kvSet(key: string, value: unknown) {
  db.prepare("INSERT INTO kv(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
    key,
    JSON.stringify(value),
  );
}

export type Item = {
  id: number;
  source: string;
  kind: "repo" | "news";
  external_id: string;
  url: string;
  title: string;
  summary: string | null;
  meta: string | null;
  score: number | null;
  status: string;
  created_at: string;
};

export type Post = {
  id: number;
  item_id: number | null;
  slug: string;
  kind: "repo" | "news";
  title: string;
  excerpt: string;
  body_md: string;
  tags: string;
  source_url: string;
  cover_path: string | null;
  social_caption: string;
  video_script: string;
  video_path: string | null;
  self_hostable: number;
  status: string;
  error: string | null;
  tg_message_id: number | null;
  created_at: string;
  published_at: string | null;
};

export const getPost = (id: number) => db.prepare("SELECT * FROM posts WHERE id = ?").get(id) as Post | undefined;
export const setPostStatus = (id: number, status: string, error: string | null = null) =>
  db.prepare("UPDATE posts SET status = ?, error = ? WHERE id = ?").run(status, error, id);

/** web -> worker: xếp một job, worker sẽ poll bảng jobs. */
export const enqueueJob = (type: string, payload: unknown = {}) =>
  Number(db.prepare("INSERT INTO jobs(type, payload) VALUES(?, ?)").run(type, JSON.stringify(payload)).lastInsertRowid);
