import fs from "node:fs";
import path from "node:path";

export type AffiliateLink = {
  slug: string;
  url: string;
  label: string;
  keywords: string[];
  kind: "vps" | "domain" | "tool" | "gear";
};

type AffiliateConfig = {
  links: AffiliateLink[];
  vpsCta?: { title: string; text: string; linkSlugs: string[] };
};

const FILE = path.resolve(process.env.AFFILIATES_FILE ?? path.join(process.cwd(), "config/affiliates.json"));

let cache: AffiliateConfig | undefined;

export function loadAffiliates(): AffiliateConfig {
  if (cache) return cache;
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, "utf8")) as AffiliateConfig;
    cache = { links: Array.isArray(raw.links) ? raw.links : [], vpsCta: raw.vpsCta };
  } catch {
    cache = { links: [] };
  }
  return cache;
}

export function resolveLink(slug: string): string | undefined {
  return loadAffiliates().links.find((l) => l.slug === slug)?.url;
}

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Các đoạn không được chèn link: inline code, link/ảnh markdown, autolink/HTML, URL trần.
const PROTECTED = /(`+[^`]*`+|!?\[[^\]]*\]\([^)]*\)|<[^>]+>|https?:\/\/\S+)/g;

/**
 * Gắn link affiliate cho lần xuất hiện đầu tiên của từ khóa mỗi link (mỗi link tối đa 1 lần),
 * bỏ qua code block, heading và link có sẵn. Nếu selfHostable thì thêm block CTA VPS cuối bài.
 */
export function applyAffiliate(md: string, opts: { postSlug: string; selfHostable: boolean }): string {
  const { links, vpsCta } = loadAffiliates();
  const href = (slug: string) => `/go/${encodeURIComponent(slug)}?from=${encodeURIComponent(opts.postSlug)}`;
  const pending = links
    .filter((l) => l.keywords?.length)
    .map((l) => ({
      link: l,
      re: new RegExp(
        `(?<![\\p{L}\\p{N}_])(${l.keywords.map(escRe).sort((a, b) => b.length - a.length).join("|")})(?![\\p{L}\\p{N}_])`,
        "iu",
      ),
    }));
  const used = new Set<string>();

  let fence: string | null = null;
  const out = md.split("\n").map((line) => {
    const f = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (f) {
      if (!fence) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
      return line;
    }
    if (fence) return line;
    if (/^\s{0,3}#{1,6}\s/.test(line) || /^( {4}|\t)/.test(line)) return line;
    if (used.size === pending.length) return line;

    // Chèn link vào đoạn văn thường; link mới chèn không bị quét lại.
    const linkify = (seg: string): string => {
      let best: { p: (typeof pending)[number]; index: number; text: string } | undefined;
      for (const p of pending) {
        if (used.has(p.link.slug)) continue;
        const m = seg.match(p.re);
        if (m && m.index !== undefined && (!best || m.index < best.index)) best = { p, index: m.index, text: m[0] };
      }
      if (!best) return seg;
      used.add(best.p.link.slug);
      const before = seg.slice(0, best.index);
      const after = seg.slice(best.index + best.text.length);
      return `${linkify(before)}[${best.text}](${href(best.p.link.slug)})${linkify(after)}`;
    };

    return line
      .split(PROTECTED)
      .map((seg, i) => (i % 2 === 1 ? seg : linkify(seg)))
      .join("");
  });

  let result = out.join("\n");
  if (opts.selfHostable && vpsCta) {
    const items = vpsCta.linkSlugs
      .map((s) => links.find((l) => l.slug === s))
      .filter((l): l is AffiliateLink => !!l)
      .map((l) => `- [${l.label.replace(/[[\]]/g, "")}](${href(l.slug)})`);
    if (items.length) {
      result += `\n\n---\n\n### ${vpsCta.title}\n\n${vpsCta.text}\n\n${items.join("\n")}\n`;
    }
  }
  return result;
}
