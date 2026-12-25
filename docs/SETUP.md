# Lập các trang & lấy khoá cho DevPulse

Làm theo thứ tự. Mỗi bước xong thì điền biến vào **Coolify → project DevPulse → app devpulse → Environment Variables**, rồi bấm **Redeploy**.

Ảnh dùng chung (tải ở `https://blog.hdung7903.id.vn/brand/…` hoặc thư mục `assets/brand/`):

| File | Dùng cho |
|---|---|
| `avatar-1080.png` | Ảnh đại diện Facebook, TikTok, YouTube, Telegram bot |
| `facebook-cover-1640x624.png` | Ảnh bìa Facebook Page |
| `youtube-banner-2560x1440.png` | Banner kênh YouTube |

URL pháp lý mà các nền tảng hỏi khi tạo app:

- Privacy Policy: `https://blog.hdung7903.id.vn/privacy`
- Terms of Service: `https://blog.hdung7903.id.vn/terms`
- Data deletion instructions: `https://blog.hdung7903.id.vn/privacy#data-deletion`
- Website / App domain: `blog.hdung7903.id.vn`

→ Đặt trước biến **`CONTACT_EMAIL`** (email liên hệ hiện trên các trang này). Meta, Google và TikTok đều cần có liên hệ.

---

## Phần giới thiệu kênh (copy)

**Tên:** DevPulse

**Giới thiệu ngắn (TikTok, ≤ 80 ký tự):**
> Repo GitHub hot & tin công nghệ mỗi ngày 🚀 Chi tiết 👇

**Giới thiệu (Facebook, YouTube):**
> DevPulse – điểm tin công nghệ và review repo GitHub đang hot bằng tiếng Việt, mỗi ngày.
> Công cụ mã nguồn mở, phần mềm tự host, AI và tin tức dành cho lập trình viên.
> Nội dung được AI hỗ trợ tóm tắt từ nguồn gốc và được biên tập trước khi đăng. Bài chi tiết: https://blog.hdung7903.id.vn

**Hạng mục:** Facebook → *Trang web tin tức & truyền thông* (hoặc *Khoa học, Công nghệ & Kỹ thuật*). YouTube → *Science & Technology*.

---

## 1. Telegram bot duyệt bài (5 phút)

1. Mở Telegram, chat với **@BotFather** → `/newbot` → tên `DevPulse Review` → username kiểu `devpulse_review_bot`.
2. Copy token → **`TELEGRAM_BOT_TOKEN`**.
3. Chat với **@userinfobot** để lấy số **Id** của bạn → **`TELEGRAM_ADMIN_CHAT_ID`**.
4. Mở chat với bot vừa tạo và bấm **Start** (bot chỉ nhắn được cho người đã start).
5. (Tuỳ chọn) `/setuserpic` với BotFather để đặt avatar.

## 2. Claude (viết bài)

1. Vào **console.anthropic.com** → Settings → API Keys → Create Key.
2. Nạp credit (Billing). Ước tính < 1 USD/ngày với 6 bài.
3. Điền **`ANTHROPIC_API_KEY`**.
4. (Tuỳ chọn) GitHub → Settings → Developer settings → Fine-grained token, không cần quyền gì → **`GITHUB_TOKEN`** (tăng giới hạn đọc README).

> Lúc này đã chạy được: blog + duyệt Telegram. Đặt `CRON_GENERATE=0 7,17 * * *` hoặc nhắn `/run` cho bot để tạo bài ngay.

## 3. Facebook Page + Reels

**Tạo Trang**
1. facebook.com → Menu → **Trang** → Tạo Trang mới: tên *DevPulse*, hạng mục như trên, phần giới thiệu như trên.
2. Đặt avatar + ảnh bìa, thêm website `https://blog.hdung7903.id.vn`.
3. Lấy **Page ID**: Trang → Giới thiệu → Minh bạch về Trang (hoặc trong URL) → **`FB_PAGE_ID`**.

**Tạo app & token**
1. **developers.facebook.com** → My Apps → Create App → loại *Business* (hoặc use case "Manage everything on your Page").
2. App Settings → Basic: điền Privacy Policy URL, Terms URL, Data deletion URL, App domain, icon (avatar). Lưu.
3. Mở **Graph API Explorer**: chọn app → *Get User Access Token* với quyền
   `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `publish_video`, `business_management` → Generate.
4. Đổi sang token dài hạn: Access Token Debugger → **Extend Access Token** (user token 60 ngày).
5. Với token dài hạn đó gọi `GET /me/accounts` trong Graph Explorer → copy `access_token` của Trang DevPulse.
   Page token lấy từ user token dài hạn **không hết hạn** → **`FB_PAGE_TOKEN`**.
6. Kiểm tra ở Access Token Debugger: Expires = *Never*, có đủ các quyền trên.

> Đăng lên Trang của chính bạn khi app ở chế độ Development là được, vì bạn là admin app. Chỉ cần App Review khi người khác dùng app.

## 4. YouTube Shorts

**Tạo kênh**
1. youtube.com (nên dùng tài khoản Google riêng cho DevPulse) → Tạo kênh → tên *DevPulse*, handle `@devpulse…`.
2. YouTube Studio → Tuỳ chỉnh: avatar, banner, mô tả như trên, liên kết blog.
3. Xác minh số điện thoại kênh (cho phép video > 15 phút và thumbnail tuỳ chỉnh).

**Tạo OAuth client**
1. **console.cloud.google.com** → New Project *DevPulse* → APIs & Services → Library → bật **YouTube Data API v3**.
2. **OAuth consent screen** (Google Auth Platform): External, tên app *DevPulse*, logo, email hỗ trợ, App domain + Privacy/Terms URL, Authorized domain `hdung7903.id.vn`. Scope: `.../auth/youtube.upload`.
3. Audience: thêm email tài khoản kênh vào **Test users**.
4. Credentials → Create Credentials → **OAuth client ID** → Web application → Authorized redirect URI:
   `https://blog.hdung7903.id.vn/auth/youtube/callback`
5. Điền **`YT_CLIENT_ID`**, **`YT_CLIENT_SECRET`**, redeploy.
6. Đăng nhập `/admin?token=<ADMIN_TOKEN>` → bấm **Kết nối YouTube** → chọn đúng kênh DevPulse.

> ⚠️ Consent screen ở chế độ **Testing** thì refresh token hết hạn sau 7 ngày → bấm **Publish app** (chuyển In production; scope upload không cần Google duyệt nếu chỉ chính bạn dùng, sẽ có cảnh báo "chưa xác minh" khi đăng nhập – bấm Advanced → tiếp tục).
> ⚠️ Project chưa qua **YouTube API audit** thì video upload bị khoá **private**. Gửi form *YouTube API Services – Audit and Quota Extension* (mô tả: tự đăng Shorts lên kênh của chính mình). Trong lúc chờ có thể đặt `YT_PRIVACY=private` và tự bấm public trong Studio.

## 5. TikTok

**Tạo tài khoản**
1. App TikTok → đăng ký tài khoản *devpulse…* → avatar, bio như trên.
2. Chuyển sang **Tài khoản doanh nghiệp/Creator** (Cài đặt → Tài khoản) để thêm link website vào bio (TikTok có thể yêu cầu đủ follower mới hiện link).

**Tạo app developer**
1. **developers.tiktok.com** → đăng nhập → Manage apps → Connect an app.
2. Điền: tên *DevPulse*, icon, category, mô tả, **Terms of Service URL**, **Privacy Policy URL**, platform **Web** với website `https://blog.hdung7903.id.vn`.
   Nếu được yêu cầu xác minh domain: chọn cách DNS TXT, gửi giá trị cho mình để thêm vào Cloudflare.
3. Add products: **Login Kit** (redirect URI `https://blog.hdung7903.id.vn/auth/tiktok/callback`) và **Content Posting API** (bật *Direct Post* nếu muốn).
4. Scopes: `user.info.basic`, `video.upload`, `video.publish`.
5. Điền **`TIKTOK_CLIENT_KEY`**, **`TIKTOK_CLIENT_SECRET`**, redeploy.
6. Trong tab **Sandbox** thêm tài khoản TikTok DevPulse làm target user để test trước khi app được duyệt.
7. `/admin` → **Kết nối TikTok**.

> Mặc định `TIKTOK_MODE=inbox`: video vào **hộp nháp/thông báo** trong app TikTok, bạn bấm đăng (thêm nhạc trend được luôn).
> Muốn tự đăng hẳn: Submit for review → sau khi được duyệt (audit) đổi `TIKTOK_MODE=direct`, `TIKTOK_PRIVACY=PUBLIC_TO_EVERYONE`. Chưa audit thì direct chỉ đăng được chế độ riêng tư.

## 6. Hoàn thiện

- Điền **`SOCIAL_FB`**, **`SOCIAL_TIKTOK`**, **`SOCIAL_YT`** (URL trang/kênh) để hiện ở chân blog.
- Thay link trong `config/affiliates.json` bằng link giới thiệu thật (Vultr, DigitalOcean, Hetzner, AZDIGI, Namecheap…), push để deploy.
- Đổi **`ADMIN_TOKEN`** sang chuỗi mới: `openssl rand -hex 24`.
- Bật lịch: `CRON_GENERATE=0 7,17 * * *`.
- Tuần đầu: duyệt kỹ từng bài trên Telegram, xem số liệu ở `/admin`.
