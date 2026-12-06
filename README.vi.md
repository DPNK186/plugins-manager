<div align="center">

[English](README.md) | **Tiếng Việt**

<img src="docs/assets/social-preview.png" alt="Plugin and Skill Manager Banner" width="100%" />

# Plugin and Skill Manager

**Kiểm soát Plugin, Skill, Rule & Ngân sách Token cho Antigravity một cách nhẹ nhàng, dễ hiểu — 100% cục bộ.**

[![License: MIT](https://img.shields.io/badge/License-MIT-38BDF8.svg)](LICENSE)
[![100% Local · Zero Telemetry](https://img.shields.io/badge/100%25%20Local-Zero%20Telemetry-34D399.svg)](PRIVACY.md)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933.svg?logo=node.js&logoColor=white)](package.json)
[![Languages: EN / VI](https://img.shields.io/badge/Languages-English%20%7C%20Ti%E1%BA%BFng%20Vi%E1%BB%87t-818CF8.svg)](locales/)
[![Plugin Footprint: 0 skills · 0 rules · 1 sidecar](https://img.shields.io/badge/0--Token%20Plugin-0%20skills%20%C2%B7%200%20rules%20%C2%B7%201%20sidecar-F59E0B.svg)](plugin.json)

</div>

> **Mới dùng Antigravity hoặc chưa từng đụng tới AI Plugin?** Hãy bắt đầu với **[Hướng dẫn 5 phút cho người mới (`GETTING_STARTED.md`)](GETTING_STARTED.md)** *(tiếng Anh)* — từng bước cụ thể, dễ hiểu, không thuật ngữ rắc rối.

---

## Vì sao công cụ này ra đời

Nếu bạn dùng Antigravity quá một tuần, chắc hẳn bạn từng gặp ít nhất một cảnh sau:

- **Bạn thấy 12 Plugin hay ho trên mạng nên cài hết.** Kết quả là AI phản hồi chậm hơn, hay quên chỉ dẫn, còn hạn mức tuần thì bay sạch từ thứ Ba.
- **Bạn đang viết tài liệu hoặc làm việc không liên quan tới code,** nhưng 30 Skill lập trình vẫn âm thầm nạp ở chế độ nền.
- **Bạn chỉ muốn tắt bớt một công cụ,** nhưng lại được bảo tự chui vào thư mục ẩn `~/.gemini/config/` và `.agents/` để sửa tay JSON mà không được làm hỏng cấu hình.
- **Mỗi lần thắc mắc một Skill dùng để làm gì,** bạn phải mở 8 tab GitHub chỉ để đọc README.

**Plugin and Skill Manager** thay thế sự mò mẫm đó bằng một bảng Side Panel gọn gàng (kèm CLI tùy chọn). Bật/tắt công cụ theo từng dự án, xem thứ gì đang ngốn **ngân sách tùy chỉnh 20.000 Token**, phát hiện sớm cuộc chat bị phình to và giữ máy sạch sẽ—với **0 cuộc gọi AI**, **không cần API key ngoài** và **0 thư viện npm runtime phụ thuộc**.

> **Chúng tôi cũng thấy nghịch lý đó (`0 skills · 0 rules · 1 sidecar`):** Một trình quản lý Plugin thì không nên tự làm chật bộ nhớ AI của bạn. Khi cài làm Plugin Antigravity, Plugin and Skill Manager chạy thuần dưới dạng Sidecar UI cục bộ với 0 Skill, Rule, Hook hay máy chủ MCP đi kèm—tiêu tốn **0 Token Context** trong mọi cuộc trò chuyện.

---

## Giải quyết đúng vấn đề bạn đang gặp

Hãy bắt đầu ở **Chế độ Cơ bản (Simple Mode)** chỉ với **`Quản lý` (`Manage`)** và **`Tình trạng` (`Health`)** (cộng thêm **`Thiết lập` (`Setup`)** khi bạn cần chỉnh Rule). Chỉ mở **Chế độ Nâng cao (Advanced Mode)** trong **`Cài đặt` (`Settings`)** khi bạn thực sự cần.

### Chế độ Cơ bản (Dùng hằng ngày — Bắt đầu tại đây)
- **Gạt công tắc thay vì tự sửa JSON (`Manage`):** Bật/tắt Plugin Global và theo dự án, Skill độc lập, Skill con đi kèm Plugin và máy chủ MCP chỉ bằng một cú bấm. Mọi chỉnh sửa đều tự động tạo bản sao lưu `.bak` theo dấu thời gian trước, và mục đã xóa được đưa vào Thùng rác (Trash Bin) để khôi phục bất cứ lúc nào.
- **Tách công cụ code khỏi dự án không phải code (`Project-Only` Mode):** Đang viết CV hay ghi chú? Gạt **`Project-Only`** sang Bật để tạm dừng các Skill, Skill Plugin và MCP Global cho thư mục đó, rồi tự động khôi phục khi tắt—trong khi các tiện ích giao diện IDE (như `agy-powertools` hay chính Side Panel này) vẫn chạy bình thường, và bạn có thể đánh dấu **`Exempt from Project-Only`** cho bất kỳ Plugin Global nào muốn giữ luôn bật.
- **Đọc tài liệu ngay trong app & khỏi đoán mò nên bật gì:** Bấm **`Docs`** trên từng thẻ để xem README ngay trong trình chỉnh sửa thay vì mở cả loạt tab GitHub, lưu/áp dụng **`Presets`**, hoặc mở **`✨ Smart Setup`** để nhận gợi ý theo dự án, tìm công cụ theo mục tiêu bằng ngôn ngữ tự nhiên và **Áp dụng nhanh đa AI** từ JSON.
- **Chặn ngân sách & cuộc chat phình to trước khi đốt sạch quota (`Health` & Trợ lý Tình trạng Chat):** Theo dõi đồng thời hai ngưỡng **20.000 Token** (**Ngân sách Rule** và **Ngân sách Tùy chỉnh khác**), dọn công cụ trùng lặp hoặc đã cũ (>90 ngày), kiểm tra cập nhật từ GitHub đã liên kết và chạy **Trợ lý Tình trạng Chat** để biết lúc nào cần `/compact` hoặc mở chat mới kèm Prompt bàn giao 1 chạm.
- **Chỉnh Rule mà không làm hỏng YAML frontmatter (`Setup`):** Chỉnh sửa trực quan `GEMINI.md`, `AGENTS.md`, `CLAUDE.md` và `.agents/rules/*.md` với kiểm tra điều kiện kích hoạt (`always_on`, `model_decision`, `glob`, `manual`) cùng bộ mẫu `.geminiignore`.
- **Trợ giúp cho người mới & chuyển đổi `EN / VI` tức thì:** Mở **`Basics 101`** trên thanh trên cùng bất kỳ lúc nào để xem giải thích dễ hiểu và Prompt mẫu, hoặc đổi giữa **English** và **Tiếng Việt** trong **`Settings`**. Thiết kế vừa vặn cả trong Side Panel ~400px lẫn trình duyệt toàn màn hình.

### Chế độ Nâng cao (Mở khi bạn sẵn sàng)
- **Thử Skill mới mà không gửi Telemetry đi đâu (`Online` Directory):** Duyệt các gói Skill chính thức và cộng đồng trực tiếp qua API công khai của GitHub, xem trước tệp an toàn trước khi cài, hoặc dán bất kỳ liên kết/cú pháp GitHub nào qua mã xác thực dùng một lần `previewToken`.
- **Thêm hàng rào bảo vệ trước khi AI chạy lệnh rủi ro (`Setup` Quyền hạn & Hook):** Quản lý quy tắc **`Chặn (Deny) > Hỏi (Ask) > Cho phép (Allow)`** với bộ mẫu an toàn 1 chạm (`An toàn cơ bản`, `Lập trình cân bằng`, `Chỉ đọc nghiêm ngặt`) và xem/chỉnh Hook trên cả 6 sự kiện vòng đời.
- **Quản lý 25+ AI Coding Agent & dùng CLI (`Utilities` & `agy-manager`):** Tự động nhận diện các Agent đã cài (`Claude Code`, `Codex`, `Gemini CLI`, `Cursor`, `Copilot`, `Windsurf`, `OpenCode`, `Cline`, `Roo Code`, v.v.), đồng bộ Skill an toàn giữa các Agent hoặc điều khiển nhanh bằng CLI `agy-manager`.
- **Sao lưu & di chuyển cấu hình an toàn:** Xuất/nhập gói `agy-manager-snapshot-v1` đã tự động loại bỏ khóa bí mật, chuyển đổi thư mục `.gemini`/`.agents` có sẵn, tạo bản lưu cục bộ `.local-data/archives/` hoặc tùy chọn sao lưu lên GitHub cá nhân bằng PAT hay Device Flow.

---

## Cài đặt (3 cách)

### 1. Cài làm Plugin Antigravity gốc (Khuyên dùng — `0 skills · 0 rules · 1 sidecar`)
```bash
agy plugin install https://github.com/kentarovn-08/plugins-manager
```
*(Sau khi cài, xem [Hướng dẫn 5 phút cho người mới](GETTING_STARTED.md#step-1-where-did-it-go-after-i-installed-it) để mở Side Panel.)*

### 2. Chạy giao diện Web cục bộ bằng Node.js
Yêu cầu **Node.js 20+** (0 thư viện npm ngoài; `git` là tùy chọn để clone/cập nhật trực tiếp):
```bash
git clone https://github.com/kentarovn-08/plugins-manager.git
cd plugins-manager
npm start
# Mở http://127.0.0.1:4318 trong trình duyệt hoặc Antigravity Side Panel
```
Để đăng ký thủ công làm Sidecar trong Antigravity:
```bash
node scripts/install-sidecar.mjs
```

### 3. Companion CLI (`agy-manager`)
Liên kết trên máy bằng `npm link` (hoặc chạy `node src/cli/index.mjs`):
```bash
agy-manager list --scope all
agy-manager enable <id> --kind skill --scope project
agy-manager disable <id> --kind plugin
agy-manager preset apply "Safe Focus"
agy-manager doctor
```

---

## Thư viện ảnh chụp màn hình

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Tab Quản lý (Dark Mode)</strong><br />
      <img src="docs/assets/preview-manage.png" alt="Tab Quản lý hiển thị thanh ngân sách, tìm kiếm, phạm vi và thẻ công cụ" />
    </td>
    <td width="50%" valign="top">
      <strong>Tình trạng &amp; Trợ lý Tình trạng Chat</strong><br />
      <img src="docs/assets/preview-health.png" alt="Tab Tình trạng hiển thị hai ngân sách 20k Token và Trợ lý Tình trạng Chat" />
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>Hộp thoại Cài đặt (Thư mục Trực tuyến)</strong><br />
      <img src="docs/assets/preview-install.png" alt="Hộp thoại Cài đặt hiển thị tab Trực tuyến" />
    </td>
    <td width="50%" valign="top">
      <strong>Side Panel 400px (Tiếng Việt)</strong><br />
      <img src="docs/assets/preview-vi.png" alt="Giao diện Side Panel 400px bằng Tiếng Việt" width="320" />
    </td>
  </tr>
</table>

---

## Quyền riêng tư, Điều khoản sử dụng & Tuyên bố miễn trừ liên kết

- **Giấy phép MIT ("NGUYÊN TRẠNG" / "AS IS"):** Phát hành theo [Giấy phép MIT](LICENSE). Phần mềm được cung cấp theo nguyên trạng **"AS IS"**, không kèm bất kỳ bảo đảm rõ ràng hay ngụ ý nào, và tác giả không chịu trách nhiệm đối với các thay đổi dữ liệu hoặc cấu hình.
- **Dự án cộng đồng độc lập (Không liên kết thương hiệu):** Plugin and Skill Manager là một dự án mã nguồn mở độc lập và **không liên kết, không được chứng thực hay tài trợ bởi** Google (Antigravity / Gemini), Anthropic, OpenAI, Vercel, Microsoft hoặc bất kỳ nhà cung cấp hay công cụ nào xuất hiện trong danh mục tích hợp. Mọi tên sản phẩm, biểu trưng và nhãn hiệu đều thuộc về chủ sở hữu tương ứng.
- **Skill, Plugin & Máy chủ MCP từ bên thứ ba:** Các kho lưu trữ cộng đồng, Skill, Plugin, Hook và máy chủ MCP được cài qua thư mục Trực tuyến hoặc Cài đặt nhanh đều do tác giả riêng của chúng xây dựng và duy trì. Người dùng hoàn toàn chịu trách nhiệm rà soát nội dung `SKILL.md`, mã lệnh, Hook và quyền hạn của bên thứ ba trước khi bật sử dụng.
- **Thực thi 100% cục bộ & Không Telemetry:** Chỉ lắng nghe trên `127.0.0.1` với kiểm tra Origin/CSRF, mã xác thực dùng một lần `previewToken` cho Cài đặt nhanh, kiểm tra đường dẫn trong thư mục quản lý, không telemetry và không phân tích bên ngoài. Xem chi tiết tại [PRIVACY.md](PRIVACY.md) và [SECURITY.md](SECURITY.md).
