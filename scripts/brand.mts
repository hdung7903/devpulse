/**
 * Sinh bộ nhận diện DevPulse vào assets/brand/:
 *   npx tsx scripts/brand.mts
 * Cùng phong cách với khung video (nền tối, gradient tím–hồng, font Be Vietnam Pro).
 */
import path from "node:path";
import fs from "node:fs/promises";
import { fontCss, FONT_STACK, renderHtml } from "../src/media/browser.ts";

const OUT = path.resolve("assets/brand");
await fs.mkdir(OUT, { recursive: true });

const BG = `background:radial-gradient(circle at 15% 20%,#4f46e5 0,transparent 45%),radial-gradient(circle at 85% 85%,#db2777 0,transparent 45%),#0b1020;`;
const base = (w: number, h: number, extra = "") => `<!doctype html><html><head><meta charset="utf-8"><style>
${fontCss()}
*{margin:0;box-sizing:border-box}
body{width:${w}px;height:${h}px;overflow:hidden;font-family:${FONT_STACK};color:#fff;${BG}}
.logo{font-weight:800;letter-spacing:-0.02em}
.logo b{color:#818cf8;font-weight:800}
.dot{display:inline-block;border-radius:50%;background:#22c55e;box-shadow:0 0 0 6px rgba(34,197,94,.18)}
.pulse{stroke:#f472b6;fill:none;stroke-linecap:round;stroke-linejoin:round}
${extra}
</style></head><body>`;

// Đường nhịp tim (pulse) – dấu hiệu nhận diện
const pulse = (w: number, sw: number) =>
  `<svg viewBox="0 0 200 60" width="${w}" class="pulsesvg"><polyline class="pulse" stroke-width="${sw}" points="0,30 60,30 75,8 92,52 108,18 120,30 200,30"/></svg>`;

// 1) Avatar 1080x1080 – dùng cho FB, TikTok, YouTube (nền tròn: giữ nội dung ở giữa)
await renderHtml(
  base(1080, 1080, `
body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px}
.mono{font-weight:800;font-size:330px;line-height:.9;letter-spacing:-0.06em}
.mono b{color:#818cf8}
`) + `<div class="mono">D<b>P</b></div>${pulse(560, 7)}</body></html>`,
  1080, 1080, path.join(OUT, "avatar-1080.png"),
);

// 2) Ảnh bìa Facebook 1640x624 (nội dung quan trọng nằm giữa ~1200px vì mobile cắt hai bên)
await renderHtml(
  base(1640, 624, `
body{display:flex;align-items:center;justify-content:center}
.c{width:1200px;display:flex;align-items:center;justify-content:space-between}
.logo{font-size:120px;display:flex;align-items:center;gap:26px}
.dot{width:34px;height:34px}
.t{font-size:44px;font-weight:700;line-height:1.3;text-align:right}
.t span{display:block;font-size:30px;font-weight:500;color:#cbd5e1;margin-top:14px}
`) + `<div class="c"><div class="logo"><i class="dot"></i><span>Dev<b>Pulse</b></span></div>
<div class="t">Repo hot &amp; tin công nghệ<br>mỗi ngày<span>blog.hdung7903.id.vn</span></div></div></body></html>`,
  1640, 624, path.join(OUT, "facebook-cover-1640x624.png"),
);

// 3) Banner YouTube 2560x1440 (vùng an toàn mọi thiết bị: 1546x423 ở giữa)
await renderHtml(
  base(2560, 1440, `
body{display:flex;align-items:center;justify-content:center}
.safe{width:1546px;height:423px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px}
.logo{font-size:150px;display:flex;align-items:center;gap:30px}
.dot{width:42px;height:42px}
.t{font-size:50px;font-weight:700;text-align:center;line-height:1.3;white-space:nowrap}
.t span{display:block;font-size:36px;font-weight:500;color:#cbd5e1;margin-top:16px}
`) + `<div class="safe"><div class="logo"><i class="dot"></i><span>Dev<b>Pulse</b></span></div>
<div class="t">Repo GitHub hot · Tin công nghệ<span>Shorts mới mỗi ngày</span></div></div></body></html>`,
  2560, 1440, path.join(OUT, "youtube-banner-2560x1440.png"),
);

// 4) Ảnh chia sẻ mặc định 1200x630 (og:image cho trang chủ)
await renderHtml(
  base(1200, 630, `
body{display:flex;flex-direction:column;justify-content:center;padding:0 90px;gap:28px}
.logo{font-size:110px;display:flex;align-items:center;gap:24px}
.dot{width:30px;height:30px}
.t{font-size:42px;font-weight:700;line-height:1.35}
.u{font-size:28px;color:#cbd5e1;font-weight:500}
`) + `<div class="logo"><i class="dot"></i><span>Dev<b>Pulse</b></span></div>
<div class="t">Tin công nghệ &amp; repo hot mỗi ngày<br>bằng tiếng Việt</div><div class="u">blog.hdung7903.id.vn</div></body></html>`,
  1200, 630, path.join(OUT, "og-default-1200x630.png"),
);

console.log("Đã tạo:", (await fs.readdir(OUT)).join(", "));
