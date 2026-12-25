# DevPulse – kiến trúc & hợp đồng module

Hai tiến trình dùng chung `DATA_DIR` (SQLite `devpulse.db` + `media/`):

- **web** (`src/web.ts`): blog SSR, `/go/:slug` affiliate redirect, `/auth/*` OAuth, `/admin/*`, `/media/*`.
- **worker** (`src/worker.ts`): cron, poll bảng `jobs`, pipeline AI → video → duyệt Telegram → đăng.

## Luồng

collect → score → pick top N → enrich → writePost → insert post(draft) → captureCover
→ renderVideo → status=review → Telegram (hoặc AUTO_APPROVE) → approve → publishPost → status=published

## Hợp đồng (chữ ký export – KHÔNG đổi khi chưa thống nhất)

```ts
// src/ai/writer.ts
export type Draft = { title: string; slug: string; excerpt: string; bodyMd: string; tags: string[];
  socialCaption: string; videoScript: string[]; selfHostable: boolean };
export async function scoreItems(items: Item[]): Promise<{ id: number; score: number; reason: string }[]>;
export async function writePost(item: Item, ctx: Enrichment): Promise<Draft>; // fallback template nếu không có ANTHROPIC_API_KEY

// src/sources/enrich.ts
export type Enrichment = { readme?: string; articleText?: string; ogImage?: string };
export async function enrich(item: Item): Promise<Enrichment>;

// src/media/tts.ts
export type Segment = { text: string; start: number; end: number };
export async function synthesize(sentences: string[], outDir: string): Promise<{ audioPath: string; segments: Segment[]; duration: number }>;

// src/media/screenshot.ts
export async function captureCover(p: { kind: "repo" | "news"; source_url: string; title: string },
  ogImage: string | undefined, outPath: string): Promise<string | null>; // ảnh dọc/ngang dùng cho blog cover + video

// src/media/video.ts
export async function renderVideo(post: Post, opts: { coverPath: string | null; outDir: string }): Promise<string>; // trả về mp4 1080x1920

// src/publishers/index.ts
export async function publishPost(post: Post, opts?: { blogOnly?: boolean }): Promise<void>; // ghi bảng publications
export const oauthRoutes: Hono; // mount tại /auth (youtube, tiktok)

// src/bot/telegram.ts
export async function sendForReview(post: Post): Promise<void>;
export function startBot(onAction: (postId: number, action: "approve" | "blog_only" | "reject") => Promise<void>): void;
export async function notify(text: string): Promise<void>;

// src/affiliate.ts
export function applyAffiliate(md: string, opts: { postSlug: string; selfHostable: boolean }): string;
export function resolveLink(slug: string): string | undefined;

// src/web/app.ts
export const app: Hono;

// src/pipeline.ts
export async function runGenerate(opts?: { limit?: number }): Promise<number[]>; // id các post đã tạo
export async function handleAction(postId: number, action: "approve" | "blog_only" | "reject"): Promise<void>;
```

Đường dẫn media lưu trong DB là **tương đối so với MEDIA_DIR** (vd `posts/12/video.mp4`), web phục vụ tại `/media/<path>`.
