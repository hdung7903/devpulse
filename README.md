# DevPulse

Kênh tin tức công nghệ và review repo hot bằng tiếng Việt, chạy tự động:
thu thập (GitHub Trending, Hacker News, RSS) → Claude chấm điểm và viết bài → dựng video dọc có giọng đọc và phụ đề →
duyệt qua Telegram → đăng lên **blog.hdung7903.id.vn**, **Facebook Page (bài + Reels)**, **YouTube Shorts**, **TikTok**.
Kiếm tiền qua link affiliate (VPS, tên miền, tool) trên blog.

```
web    (nhẹ, 256MB) : blog SSR, /go/:slug (affiliate + đếm click), /auth/* (OAuth), /admin
worker (nặng)       : cron, pipeline AI, TTS, Playwright + FFmpeg render, đăng bài, bot Telegram
        └── dùng chung volume /data (SQLite + media), giao tiếp qua bảng jobs
```

Chi tiết module: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Chạy local

```bash
pnpm install
npx playwright install chromium     # trình duyệt để chụp ảnh và dựng khung video
bash scripts/fetch-piper.sh         # giọng Piper tiếng Việt (tự host)
python3 -m venv .venv && .venv/bin/pip install edge-tts piper-tts
cp .env.example .env                # điền khoá; thêm PYTHON_BIN=.venv/bin/python, PORT=4300, PUBLIC_URL=http://localhost:4300

pnpm run cli -- generate 1           # tạo thử 1 bài + video (không có ANTHROPIC_API_KEY thì dùng template)
pnpm run cli -- list
pnpm run cli -- blog <id>            # chỉ đăng lên blog
pnpm run dev:web                     # mở http://localhost:4300
pnpm run dev:worker                  # cron + bot Telegram
```

## Giọng đọc (TTS)

| Provider | Chất lượng | Tài nguyên | Ghi chú |
|---|---|---|---|
| `edge` | Tốt nhất (Microsoft Neural: NamMinh, HoaiMy) | Gần như 0 | Miễn phí nhưng không chính thức, đôi khi bị từ chối |
| `piper` | Khá, hơi máy | CPU, ~230MB RAM, <1s/câu | Tự host hoàn toàn, luôn chạy được |
| `http` | Tuỳ model | GPU | Trỏ `TTS_HTTP_URL` tới server TTS tự host (VieNeu-TTS, F5-TTS…) nếu muốn giọng clone |

Mặc định `TTS_PROVIDERS=piper` (ổn định). Muốn giọng Microsoft thì đặt `edge,piper`: edge lỗi sẽ tự chuyển sang piper. Lưu ý edge hay bị chặn theo IP.

## Kết nối nền tảng

**Telegram (duyệt bài):** tạo bot với @BotFather, lấy chat id với @userinfobot, rồi điền `TELEGRAM_BOT_TOKEN` và `TELEGRAM_ADMIN_CHAT_ID`.
Mỗi bài mới gửi video kèm 3 nút ✅ Đăng tất cả / 📝 Chỉ blog / ❌ Bỏ. Lệnh `/status` và `/run`.

**Facebook Page:** tạo app tại developers.facebook.com và xin quyền `pages_manage_posts`, `pages_read_engagement`, `publish_video`.
Lấy **Page access token dài hạn**, điền `FB_PAGE_ID` và `FB_PAGE_TOKEN`.

**YouTube Shorts:** trong Google Cloud bật YouTube Data API v3 và tạo OAuth client loại *Web*,
redirect URI `https://blog.hdung7903.id.vn/auth/youtube/callback`. Điền `YT_CLIENT_ID`/`YT_CLIENT_SECRET`, rồi mở
`https://blog.hdung7903.id.vn/auth/youtube?token=<ADMIN_TOKEN>` để đăng nhập kênh.
⚠️ Project API chưa qua audit của Google thì video upload sẽ bị khoá ở chế độ **private**. Cần gửi form audit để đăng public.

**TikTok:** tạo app tại developers.tiktok.com, thêm Login Kit và Content Posting API (scope `video.upload`, `video.publish`),
redirect URI `https://blog.hdung7903.id.vn/auth/tiktok/callback`. Điền key/secret rồi mở `/auth/tiktok?token=<ADMIN_TOKEN>`.
⚠️ App chưa được TikTok audit thì direct post chỉ đăng được `SELF_ONLY`. Vì vậy mặc định là `TIKTOK_MODE=inbox`:
video được đẩy vào **hộp nháp** TikTok, bạn mở app và bấm đăng.

## Affiliate

Sửa `config/affiliates.json`: thay các URL `REPLACE-ME` bằng link giới thiệu của bạn (Vultr, DigitalOcean, Hetzner, AZDIGI, Namecheap…).
Từ khoá trong bài được tự gắn link `/go/<slug>`. Bài về phần mềm tự host có thêm khối CTA "Tự host trên VPS".
Thống kê click theo link và theo bài xem ở `/admin?token=<ADMIN_TOKEN>`.

## Deploy (Coolify)

Build pack **Docker Compose** từ repo này. Gán domain `https://blog.hdung7903.id.vn` cho service `web` (port 3000).
Khai báo biến môi trường trong Coolify theo `.env.example`. Volume `devpulse-data` giữ DB và media.

## Nguyên tắc nội dung

- Tóm tắt và bình luận bằng lời của mình, luôn ghi nguồn, không dịch nguyên văn bài báo.
- Không bịa tính năng: AI chỉ viết dựa trên README hoặc bài gốc.
- Gắn nhãn nội dung AI (`containsSyntheticMedia` trên YouTube, `is_aigc` trên TikTok) và công bố link affiliate trên blog.
- Giữ bước duyệt Telegram, nhất là giai đoạn đầu.
