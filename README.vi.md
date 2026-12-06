<div align="center">

[English](README.md) | **Tiếng Việt**

<img src="docs/assets/social-preview.png" alt="Plugin and Skill Manager Banner" width="100%" />

# Plugin and Skill Manager

**Kiểm soát trực quan, 100% cục bộ các AI Plugin, Skill, Rule & Ngân sách Context**

[![License: MIT](https://img.shields.io/badge/License-MIT-38BDF8.svg)](LICENSE)
[![100% Local · Zero Telemetry](https://img.shields.io/badge/100%25%20Local-Zero%20Telemetry-34D399.svg)](PRIVACY.md)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933.svg?logo=node.js&logoColor=white)](package.json)
[![Languages: EN / VI](https://img.shields.io/badge/Languages-English%20%7C%20Ti%E1%BA%BFng%20Vi%E1%BB%87t-818CF8.svg)](locales/)
[![Plugin Footprint: 0 skills · 0 rules · 1 sidecar](https://img.shields.io/badge/0--Token%20Plugin-0%20skills%20%C2%B7%200%20rules%20%C2%B7%201%20sidecar-F59E0B.svg)](plugin.json)

</div>

---

## Vấn đề & Giải pháp (Tổng quan 30 giây)

Mỗi Skill, tệp Rule, Subagent và cấu trúc MCP luôn bật đều tiêu tốn một phần trong **ngân sách tùy chỉnh 20.000 Token** của Antigravity—khiến phản hồi chậm hơn, làm chật Context cuộc trò chuyện và tiêu hao hạn mức nhanh hơn.

**Plugin and Skill Manager** mang đến một giao diện Side Panel gọn nhẹ, dễ hiểu (cùng CLI đi kèm) để bạn bật/tắt công cụ theo từng dự án, theo dõi trực tiếp ngân sách Token, xử lý trùng lặp và giữ không gian làm việc luôn tinh gọn—với **0 cuộc gọi AI**, **không cần API key ngoài** và **0 thư viện npm runtime phụ thuộc**.

> **0-Token Plugin Footprint (`0 skills · 0 rules · 1 sidecar`):** Khi cài đặt dưới dạng Plugin Antigravity, Plugin and Skill Manager hoạt động hoàn toàn như một giao diện Sidecar cục bộ với 0 Skill, Rule, Hook hay máy chủ MCP đi kèm—tiêu tốn **0 Token Context** trong mọi cuộc trò chuyện của bạn.

---

## Tính năng nổi bật

### Chế độ Cơ bản (Dùng hằng ngày)
- **`Quản lý` (`Manage`):** Bật/tắt Plugin Global và theo dự án, Skill độc lập, Skill con đi kèm Plugin, máy chủ MCP và **Chế độ Chỉ dự án này** (`Project-Only Mode`)—luôn tự động tạo bản sao lưu `.bak` theo dấu thời gian và xóa an toàn vào Thùng rác hệ điều hành (OS Trash).
- **`Tình trạng` (`Health`) & Trợ lý Tình trạng Chat:** Theo dõi đồng thời hai ngưỡng 20.000 Token (**Ngân sách Rule** và **Ngân sách Tùy chỉnh khác**), phát hiện công cụ trùng lặp, rà soát cấu hình cũ (>90 ngày), kiểm tra cập nhật từ các kho GitHub đã liên kết và theo dõi sức khỏe Context cuộc chat kèm Prompt bàn giao 1 chạm.
- **`Thiết lập` (`Setup`):** Trình chỉnh sửa trực quan cho `GEMINI.md`, `AGENTS.md`, `CLAUDE.md` và `.agents/rules/*.md` với kiểm tra điều kiện kích hoạt YAML (`always_on`, `model_decision`, `glob`, `manual`) cùng mẫu `.geminiignore`.
- **`Gợi ý thông minh` (`Smart Setup`):** Đề xuất công cụ phù hợp theo cấu trúc dự án, tìm kiếm theo mục tiêu bằng tiếng Việt tự nhiên và **Áp dụng nhanh cấu hình đa AI** từ khối JSON.
- **`Hướng dẫn` (`Basics 101`):** Cẩm nang dễ hiểu cho người mới, kèm Prompt mẫu sao chép nhanh và bảng tra cứu lệnh.
- **`EN / VI`:** Chuyển đổi tức thì giữa **English** và **Tiếng Việt** trong Cài đặt, thiết kế tối ưu cho cả Side Panel (~400px) lẫn cửa sổ trình duyệt lớn.

### Chế độ Nâng cao (Công cụ chuyên sâu & Đa Agent)
- **Thư mục `Trực tuyến` (`Online`) không Telemetry:** Duyệt các gói Skill chính thức và cộng đồng trực tiếp qua API công khai của GitHub, xem trước tệp an toàn trước khi cài đặt, hoặc dán bất kỳ liên kết/lệnh GitHub nào kèm bước xem trước (`previewToken`).
- **Bộ chuyển đổi 25+ AI Agent & CLI `agy-manager`:** Tự động nhận diện các AI Coding Agent đã cài trên máy (`Claude Code`, `Codex`, `Gemini CLI`, `Cursor`, `Copilot`, `Windsurf`, `OpenCode`, `Cline`, `Roo Code`, v.v.), đồng bộ Skill an toàn giữa các Agent và cung cấp CLI `agy-manager` dùng chung.
- **Trung tâm Quyền hạn & Hook:** Quản lý quy tắc theo thứ tự ưu tiên **`Chặn (Deny) > Hỏi (Ask) > Cho phép (Allow)`** với bộ mẫu an toàn 1 chạm (`An toàn cơ bản`, `Lập trình cân bằng`, `Chỉ đọc nghiêm ngặt`) và xem/chỉnh Hook trên cả 6 sự kiện vòng đời.
- **Sao lưu cục bộ & GitHub:** Xuất/nhập gói cấu hình `agy-manager-snapshot-v1` đã tự động loại bỏ khóa bí mật, chuyển đổi thiết lập `.gemini`/`.agents` thủ công sang dạng chuẩn, tạo bản lưu cục bộ `.local-data/archives/` hoặc tùy chọn sao lưu lên GitHub cá nhân bằng PAT hay Device Flow.

---

## Cài đặt (3 cách)

### 1. Cài làm Plugin Antigravity gốc (Khuyên dùng — `0 skills · 0 rules · 1 sidecar`)
```bash
agy plugin install https://github.com/kentarovn-08/plugins-manager
```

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
