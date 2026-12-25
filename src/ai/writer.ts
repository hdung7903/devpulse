import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { config, enabled } from "../config.js";
import type { Item } from "../db.js";
import type { Enrichment } from "../sources/enrich.js";

export type Draft = {
  title: string;
  slug: string;
  excerpt: string;
  bodyMd: string;
  tags: string[];
  socialCaption: string;
  videoScript: string[];
  selfHostable: boolean;
};

let client: Anthropic | null = null;
const claude = () => (client ??= new Anthropic({ apiKey: config.ANTHROPIC_API_KEY }));

export function slugify(s: string, max = 70): string {
  return (
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, max)
      .replace(/-+$/g, "") || "bai-viet"
  );
}

const meta = (item: Item): Record<string, unknown> => {
  try {
    return JSON.parse(item.meta ?? "{}");
  } catch {
    return {};
  }
};

type ParsedMessage<T> = { stop_reason: string | null; parsed_output: T | null };

function unwrap<T>(res: ParsedMessage<T>, what: string): T {
  if (res.stop_reason === "refusal") throw new Error(`Claude từ chối yêu cầu (${what})`);
  if (res.stop_reason === "max_tokens") throw new Error(`Claude bị cắt do max_tokens (${what})`);
  if (!res.parsed_output) throw new Error(`Claude trả về dữ liệu không hợp lệ (${what})`);
  return res.parsed_output;
}

// ---------- scoreItems ----------

const ScoreSchema = z.object({
  scores: z.array(z.object({ id: z.number().int(), score: z.number(), reason: z.string() })),
});

function heuristicScore(item: Item): number {
  const m = meta(item);
  if (item.kind === "repo") {
    const today = Number(m.starsToday ?? 0);
    const pts = Number(m.points ?? 0);
    return Math.min(100, 30 + Math.log10(1 + today) * 22 + Math.log10(1 + pts) * 10);
  }
  const pts = Number(m.points ?? 0);
  return Math.min(100, (item.source === "hn" ? 25 : 35) + Math.log10(1 + pts) * 18);
}

export async function scoreItems(items: Item[]): Promise<{ id: number; score: number; reason: string }[]> {
  if (items.length === 0) return [];
  if (!enabled.claude) {
    return items.map((it) => ({ id: it.id, score: Math.round(heuristicScore(it)), reason: "heuristic" }));
  }
  const list = items
    .map((it) =>
      JSON.stringify({
        id: it.id,
        kind: it.kind,
        title: it.title,
        summary: (it.summary ?? "").slice(0, 300),
        meta: meta(it),
      }),
    )
    .join("\n");

  const res = await claude().beta.messages.parse({
    model: config.CLAUDE_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: betaZodOutputFormat(ScoreSchema) },
    system:
      "Bạn là biên tập viên của DevPulse, kênh tin công nghệ cho lập trình viên Việt Nam. " +
      "Chấm điểm 0-100 mức đáng đăng của từng mục: độ hot, hữu ích thực tế cho dev, có thể tự host/dùng ngay thì cộng điểm. " +
      "Trừ mạnh điểm với drama, chính trị, tin đồn, quảng cáo, nội dung quá hẹp hoặc chỉ dành cho thị trường Mỹ. " +
      "Lý do viết ngắn gọn bằng tiếng Việt (≤ 15 từ). Trả về đủ mọi id.",
    messages: [{ role: "user", content: `Danh sách mục (mỗi dòng một JSON):\n${list}` }],
  });
  const out = unwrap(res, "scoreItems");
  const valid = new Set(items.map((i) => i.id));
  return out.scores
    .filter((s) => valid.has(s.id))
    .map((s) => ({ ...s, score: Math.max(0, Math.min(100, s.score)) }));
}

// ---------- writePost ----------

const DraftSchema = z.object({
  title: z.string(),
  slug: z.string(),
  excerpt: z.string(),
  bodyMd: z.string(),
  tags: z.array(z.string()),
  socialCaption: z.string(),
  videoScript: z.array(z.string()),
  selfHostable: z.boolean(),
});

const WRITER_SYSTEM = `Bạn là cây bút của DevPulse – kênh tin tức & review repo công nghệ bằng tiếng Việt cho lập trình viên.

Giọng văn: thân thiện, rõ ràng, chính xác, như một người anh em dev chia sẻ đồ hay. Không giật tít sai sự thật, không phóng đại.

Quy tắc bắt buộc:
- CHỈ dựa trên thông tin trong README / bài gốc được cung cấp. Không bịa tính năng, số liệu, benchmark hay lệnh cài đặt.
- Tóm tắt và bình luận bằng lời của mình, không dịch nguyên văn từng đoạn.
- Giữ nguyên tên riêng, tên công nghệ bằng tiếng Anh.

Đầu ra:
- title: tiêu đề tiếng Việt hấp dẫn nhưng trung thực, ≤ 90 ký tự.
- slug: ascii kebab-case không dấu, ≤ 70 ký tự.
- excerpt: 1–2 câu tóm tắt, ≤ 200 ký tự (dùng làm meta description).
- bodyMd: 400–900 chữ markdown, có heading "##". Với repo gồm các phần: Nó là gì, Điểm nổi bật, Cài đặt nhanh (chỉ dùng lệnh có trong README, đặt trong code block; nếu README không có lệnh thì hướng dẫn xem README), Khi nào nên dùng. Với tin tức: bối cảnh, nội dung chính, ý nghĩa với dev Việt. Không lặp lại tiêu đề ở đầu bài. Dòng cuối cùng đúng định dạng: "Nguồn: <url gốc>".
- tags: 3–6 tag ngắn, chữ thường (vd: "self-hosted", "ai", "rust").
- socialCaption: ≤ 600 ký tự cho Facebook/TikTok/YouTube, mở đầu bằng hook, có emoji vừa phải, kết bằng 3–6 hashtag (luôn có #DevPulse). Không chèn link.
- videoScript: 6–10 câu ngắn (mỗi câu ≤ 22 từ) để đọc giọng TTS trong khoảng 35–55 giây. Câu đầu là hook gây tò mò. Câu cuối kêu gọi theo dõi DevPulse. Viết để máy đọc tự nhiên: số viết bằng chữ khi cần (vd "mười hai nghìn sao"), tránh ký hiệu, URL, markdown, emoji; tên tiếng Anh giữ nguyên.
- selfHostable: true nếu đây là phần mềm có thể tự host trên server/VPS (có Docker, binary server, web app tự triển khai...), ngược lại false.`;

function buildUserPrompt(item: Item, ctx: Enrichment): string {
  const parts = [
    `Loại: ${item.kind === "repo" ? "repo GitHub" : "tin tức"}`,
    `Tiêu đề gốc: ${item.title}`,
    `URL gốc: ${item.url}`,
  ];
  if (item.summary) parts.push(`Mô tả ngắn: ${item.summary}`);
  const m = meta(item);
  if (Object.keys(m).length) parts.push(`Số liệu: ${JSON.stringify(m)}`);
  if (ctx.repoMeta) parts.push(`Metadata repo: ${JSON.stringify(ctx.repoMeta)}`);
  if (ctx.readme) parts.push(`README:\n<readme>\n${ctx.readme}\n</readme>`);
  if (ctx.articleText) parts.push(`Nội dung bài gốc:\n<article>\n${ctx.articleText}\n</article>`);
  if (!ctx.readme && !ctx.articleText)
    parts.push("(Không lấy được nội dung đầy đủ – viết ngắn gọn, chỉ dựa trên tiêu đề/mô tả, không suy diễn.)");
  return parts.join("\n\n");
}

function fallbackDraft(item: Item, ctx: Enrichment): Draft {
  const m = meta(item);
  const isRepo = item.kind === "repo";
  const name = isRepo ? item.title.split("/")[1] ?? item.title : item.title;
  const desc = item.summary || ctx.repoMeta?.description || "";
  const firstPara =
    (ctx.readme ?? ctx.articleText ?? "")
      .split(/\n\s*\n/)
      .filter((p) => !/^\s*(<|```|\||!\[|\[!\[)/.test(p))
      .map((p) => p.replace(/<[^>]*>/g, " ").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[#>*`]/g, "").replace(/\s+/g, " ").trim())
      .find((p) => p.length > 60 && /[a-zA-ZÀ-ỹ]{3,}/.test(p)) ?? "";
  const title = isRepo ? `${name}: repo đang hot trên GitHub hôm nay` : item.title;
  const stars = Number(ctx.repoMeta?.stars ?? m.stars ?? 0);
  const body = [
    isRepo ? "## Nó là gì?" : "## Chuyện gì đang xảy ra?",
    desc || "Một cái tên đang được cộng đồng chú ý.",
    firstPara ? `\n${firstPara.slice(0, 800)}` : "",
    isRepo ? "\n## Điểm nổi bật" : "",
    isRepo && stars ? `- Khoảng ${stars.toLocaleString("vi-VN")} sao trên GitHub` : "",
    isRepo && m.language ? `- Ngôn ngữ chính: ${m.language}` : "",
    isRepo && ctx.repoMeta?.license ? `- Giấy phép: ${ctx.repoMeta.license}` : "",
    isRepo ? "\n## Cài đặt nhanh\nXem hướng dẫn chi tiết trong README của repo." : "",
    `\nNguồn: ${item.url}`,
  ]
    .filter(Boolean)
    .join("\n");
  const tags = isRepo ? ["github", "open-source", ...(m.language ? [String(m.language).toLowerCase()] : [])] : ["tin-cong-nghe"];
  return {
    title,
    slug: slugify(isRepo ? `${name}-github` : item.title),
    excerpt: (desc || title).slice(0, 200),
    bodyMd: body,
    tags,
    socialCaption: `🔥 ${title}\n\n${desc}`.slice(0, 520) + "\n\n#DevPulse #CongNghe #LapTrinh",
    videoScript: [
      isRepo ? `Hôm nay trên GitHub, ${name} đang cực kỳ hot.` : `Tin công nghệ đáng chú ý hôm nay.`,
      ...(desc ? [desc.slice(0, 140)] : []),
      isRepo ? "Đây là một dự án mã nguồn mở mà anh em dev nên để mắt tới." : "Đây là thông tin mà anh em dev nên biết.",
      "Chi tiết đầy đủ có trên blog DevPulse.",
      "Theo dõi DevPulse để cập nhật công nghệ mỗi ngày nhé.",
    ],
    selfHostable: false,
  };
}

function normalizeDraft(d: Draft): Draft {
  return {
    ...d,
    title: d.title.trim().slice(0, 120),
    slug: slugify(d.slug || d.title),
    excerpt: d.excerpt.trim().slice(0, 300),
    tags: [...new Set(d.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 6),
    socialCaption: d.socialCaption.trim().slice(0, 2000),
    videoScript: d.videoScript.map((s) => s.trim()).filter(Boolean).slice(0, 12),
  };
}

export async function writePost(item: Item, ctx: Enrichment): Promise<Draft> {
  if (!enabled.claude) return fallbackDraft(item, ctx);
  const res = await claude().beta.messages.parse({
    model: config.CLAUDE_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(DraftSchema) },
    system: WRITER_SYSTEM,
    messages: [{ role: "user", content: buildUserPrompt(item, ctx) }],
  });
  const draft = unwrap(res, `writePost ${item.url}`);
  return normalizeDraft(draft);
}
