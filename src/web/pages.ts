/**
 * Trang tĩnh: giới thiệu, chính sách quyền riêng tư, điều khoản.
 * Meta (Facebook app), Google (OAuth consent screen) và TikTok (Content Posting API) đều yêu cầu
 * URL Privacy Policy + Terms of Service, và người duyệt app thường đọc tiếng Anh -> mỗi trang có thêm bản tóm tắt tiếng Anh.
 */
import { config } from "../config.js";
import { esc, layout } from "./views.js";

const UPDATED = "25/12/2026";
const contact = () => {
  const mail = process.env.CONTACT_EMAIL;
  return mail && /^[^\s@<>"]+@[^\s@<>"]+$/.test(mail)
    ? `email <a href="mailto:${esc(mail)}">${esc(mail)}</a>`
    : `tin nhắn tới trang Facebook của DevPulse`;
};
const contactEn = () => {
  const mail = process.env.CONTACT_EMAIL;
  return mail && /^[^\s@<>"]+@[^\s@<>"]+$/.test(mail) ? `<a href="mailto:${esc(mail)}">${esc(mail)}</a>` : "a message to the DevPulse Facebook Page";
};

const page = (path: string, title: string, description: string, body: string) =>
  layout({ title: `${title} – DevPulse`, description, path }, `<article class="static">${body}</article>`);

export function aboutPage() {
  return page(
    "/about",
    "Giới thiệu",
    "DevPulse – điểm tin công nghệ và review repo GitHub đang hot bằng tiếng Việt.",
    `<h1>Giới thiệu DevPulse</h1>
<p>DevPulse là kênh điểm tin công nghệ và review các repo GitHub đang được chú ý, viết bằng tiếng Việt, cho lập trình viên và người thích tự host phần mềm.</p>
<h2>Nội dung được làm thế nào</h2>
<ul>
<li>Hệ thống tự động theo dõi GitHub Trending, Hacker News và các trang tin công nghệ.</li>
<li>Bài viết và video được AI hỗ trợ tóm tắt dựa trên README hoặc bài gốc, sau đó được người biên tập duyệt trước khi đăng.</li>
<li>Mọi bài đều ghi rõ nguồn. DevPulse tóm tắt và bình luận, không sao chép nguyên văn.</li>
</ul>
<h2>Kiếm tiền &amp; minh bạch</h2>
<p>Một số bài có link giới thiệu (affiliate), ví dụ nhà cung cấp VPS hoặc tên miền. Nếu bạn mua qua link này, DevPulse có thể nhận hoa hồng mà bạn không phải trả thêm. Việc này không ảnh hưởng tới nội dung đánh giá.</p>
<h2>Liên hệ</h2>
<p>Góp ý, báo sai sót hoặc yêu cầu gỡ nội dung: ${contact()}.</p>
<p><a href="/privacy">Chính sách quyền riêng tư</a> · <a href="/terms">Điều khoản sử dụng</a></p>`,
  );
}

export function privacyPage() {
  const site = esc(config.PUBLIC_URL);
  return page(
    "/privacy",
    "Chính sách quyền riêng tư",
    "Chính sách quyền riêng tư của DevPulse: dữ liệu nào được thu thập và cách sử dụng.",
    `<h1>Chính sách quyền riêng tư</h1>
<p class="muted">Cập nhật: ${UPDATED} · Áp dụng cho ${site} và ứng dụng DevPulse kết nối với Facebook, YouTube và TikTok.</p>

<h2>1. Người đọc blog</h2>
<ul>
<li>Blog không yêu cầu đăng ký tài khoản, không dùng cookie quảng cáo hay công cụ theo dõi của bên thứ ba.</li>
<li>Khi bạn bấm một link giới thiệu (đường dẫn <code>/go/…</code>), chúng tôi ghi lại tên link, bài viết chứa link, trang giới thiệu (referer) và thời điểm, để thống kê số lượt bấm. Chúng tôi <b>không</b> lưu địa chỉ IP hay định danh cá nhân trong thống kê này.</li>
<li>Máy chủ web có thể ghi log kỹ thuật tạm thời (địa chỉ IP, trình duyệt) phục vụ vận hành và bảo mật.</li>
<li>Khi rời blog sang trang của bên thứ ba (nhà cung cấp VPS, GitHub, trang tin gốc…), chính sách của trang đó được áp dụng.</li>
</ul>

<h2>2. Ứng dụng DevPulse trên Facebook, YouTube và TikTok</h2>
<p>Ứng dụng DevPulse chỉ được dùng để <b>đăng nội dung của chính DevPulse</b> lên các tài khoản do DevPulse sở hữu:</p>
<ul>
<li><b>Facebook:</b> đăng bài và video Reels lên Trang DevPulse (quyền quản lý bài viết của Trang).</li>
<li><b>YouTube:</b> tải video lên kênh DevPulse (quyền <code>youtube.upload</code>).</li>
<li><b>TikTok:</b> đọc thông tin cơ bản của tài khoản DevPulse và tải/đăng video lên tài khoản đó (<code>user.info.basic</code>, <code>video.upload</code>, <code>video.publish</code>).</li>
</ul>
<p>Ứng dụng không đọc, thu thập hay lưu dữ liệu của người dùng khác trên các nền tảng này. Token truy cập chỉ được lưu trên máy chủ của DevPulse, không chia sẻ cho bên thứ ba và chỉ dùng cho việc đăng bài nói trên.</p>

<h2>3. Dịch vụ bên thứ ba</h2>
<p>Để tạo nội dung, DevPulse gửi nội dung công khai (README, bài báo gốc) tới dịch vụ AI (Anthropic Claude) để tóm tắt. Không có dữ liệu cá nhân của người đọc được gửi đi.</p>

<h2 id="data-deletion">4. Xoá dữ liệu</h2>
<p>Bạn có thể yêu cầu xoá mọi dữ liệu liên quan tới bạn bằng ${contact()}. Chúng tôi xử lý trong vòng 30 ngày.
Bạn cũng có thể thu hồi quyền của ứng dụng DevPulse bất cứ lúc nào trong cài đặt bảo mật của Facebook, Google hoặc TikTok; khi đó token tương ứng mất hiệu lực và sẽ bị xoá khỏi máy chủ.</p>

<h2>5. Thay đổi</h2>
<p>Chính sách có thể được cập nhật; ngày cập nhật luôn ghi ở đầu trang.</p>

<hr>
<h2 lang="en">Privacy Policy (English summary)</h2>
<div lang="en">
<p>Last updated: 2026-12-25. Applies to ${site} and the DevPulse app connected to Facebook, YouTube and TikTok.</p>
<ul>
<li><b>Blog readers:</b> no accounts, no advertising cookies or third-party trackers. Clicks on referral links (<code>/go/…</code>) are counted with link name, post, referrer and time only; no IP address or personal identifier is stored in these statistics. Web server logs may temporarily contain technical data (IP, user agent) for operations and security.</li>
<li><b>Platform integrations:</b> the DevPulse app is used only to publish DevPulse's own content to accounts owned by DevPulse: posts and Reels on the DevPulse Facebook Page, video uploads to the DevPulse YouTube channel (<code>youtube.upload</code>), and video upload/publishing to the DevPulse TikTok account (<code>user.info.basic</code>, <code>video.upload</code>, <code>video.publish</code>). The app does not read, collect or store data about other users. Access tokens are stored only on DevPulse's server, are never shared with third parties and are used only for publishing.</li>
<li><b>Third-party services:</b> public source material (READMEs, articles) is sent to an AI service (Anthropic Claude) for summarization. No reader personal data is sent.</li>
<li><b>Data deletion:</b> request deletion of any data related to you via ${contactEn()}; requests are handled within 30 days. You can revoke the DevPulse app at any time in your Facebook, Google or TikTok security settings, after which the related token is invalidated and deleted from our server.</li>
</ul>
</div>`,
  );
}

export function termsPage() {
  return page(
    "/terms",
    "Điều khoản sử dụng",
    "Điều khoản sử dụng nội dung và dịch vụ của DevPulse.",
    `<h1>Điều khoản sử dụng</h1>
<p class="muted">Cập nhật: ${UPDATED}</p>
<ol>
<li><b>Nội dung tham khảo.</b> Bài viết và video của DevPulse mang tính thông tin, được AI hỗ trợ và người biên tập duyệt. Chúng tôi cố gắng chính xác nhưng không bảo đảm tuyệt đối; hãy kiểm tra tài liệu gốc trước khi dùng phần mềm hoặc làm theo hướng dẫn, nhất là trên hệ thống quan trọng.</li>
<li><b>Nguồn &amp; bản quyền.</b> Mỗi bài đều dẫn nguồn gốc. Tên dự án, logo và nội dung gốc thuộc về chủ sở hữu tương ứng. Nếu bạn là chủ sở hữu và muốn chỉnh sửa hoặc gỡ nội dung, liên hệ qua ${contact()}; chúng tôi phản hồi trong vòng 7 ngày.</li>
<li><b>Link giới thiệu.</b> Một số link là link affiliate; DevPulse có thể nhận hoa hồng khi bạn mua hàng qua đó mà bạn không phải trả thêm.</li>
<li><b>Sử dụng lại nội dung.</b> Bạn được trích dẫn ngắn kèm link về bài gốc trên DevPulse. Không sao chép toàn bộ bài hoặc video khi chưa được đồng ý.</li>
<li><b>Ứng dụng DevPulse</b> trên Facebook, YouTube và TikTok chỉ dùng để đăng nội dung của DevPulse lên tài khoản của DevPulse, tuân theo điều khoản của từng nền tảng (bao gồm Điều khoản dịch vụ của YouTube và Chính sách quyền riêng tư của Google).</li>
<li><b>Thay đổi.</b> Điều khoản có thể được cập nhật; việc tiếp tục sử dụng đồng nghĩa với việc chấp nhận bản mới.</li>
</ol>
<hr>
<h2 lang="en">Terms of Service (English summary)</h2>
<div lang="en"><ol>
<li>DevPulse content is informational, AI-assisted and human-reviewed, provided without warranty. Verify with the original sources before acting on it.</li>
<li>Every post credits its source. Project names, logos and original material belong to their owners. Owners can request corrections or removal via ${contactEn()}; we respond within 7 days.</li>
<li>Some links are affiliate links; DevPulse may earn a commission at no extra cost to you.</li>
<li>Short quotes with a link back are welcome; do not republish full posts or videos without permission.</li>
<li>The DevPulse app on Facebook, YouTube and TikTok is used solely to publish DevPulse's own content to DevPulse-owned accounts, in accordance with each platform's terms (including the YouTube Terms of Service and Google Privacy Policy).</li>
<li>These terms may change; continued use means acceptance of the updated terms.</li>
</ol></div>`,
  );
}
