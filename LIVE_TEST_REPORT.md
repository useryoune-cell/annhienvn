# Kiểm tra website Render ngày 02/12/2026

- URL: https://annhienvn.onrender.com/
- Thời điểm hoàn thành: 02/12/2026 lúc 01:16 UTC+7.
- Mã ứng dụng đối chiếu: `6a71561`. Nội dung ba tệp `app.js`, `index.html`, `sw.js` trên Render khớp bản GitHub; không cần chờ thêm deploy ứng dụng ở thời điểm kiểm tra.
- Cách thử: trình duyệt Chromium tự động, giao diện máy tính và viewport điện thoại, tài khoản minh họa; API chat/ảnh/research gọi thật.

| Nhóm | Kết quả |
| --- | --- |
| Đăng ký | PASS: chỉ tạo tài khoản, vào app, chưa có gia đình |
| Tạo gia đình | PASS: tạo ở bên trong app, có mã mời và quyền chủ |
| Vào ẩn danh | PASS: mã trước → vai trò sau → Enter → active ngay, không chờ duyệt; reload giữ hồ sơ |
| Quyền riêng tư | PASS: chủ không đọc được thread/audio riêng tư; bật chia sẻ thì đọc được, thu hồi thì bị chặn; không xóa nội dung người khác |
| Chat đồng hành | PASS: phản hồi tiếng Việt từ API thật |
| Ảnh và nhật ký | PASS: ảnh đọc được, lưu bữa, sửa 50% thành 75%, giữ ảnh/chat sau reload. Ảnh thử là bảng tính năng, không phải kiểm định định lượng khẩu phần |
| Research thuốc | PASS: có tìm kiếm và nguồn MedlinePlus thực cho câu hỏi aspirin/warfarin |
| Voice thật | BỊ CHẶN: endpoint của app trả HTTP 502 và mã `tts_key_required`; cần TTS hoặc khóa Voice Chat phù hợp |
| PWA/mobile | PASS: manifest, icons, service worker và vỏ ngoại tuyến; không tràn ngang trong phiên mobile |
| JavaScript | PASS: không có lỗi JavaScript chưa xử lý trong các trang thử |

Không gọi kết quả mô phỏng Voice ở local là kết quả Voice thật trên Render. Không kiểm chứng cài PWA trên thiết bị Android/iPhone vật lý hoặc khả năng chẩn đoán y khoa.

Sau thử, lịch sử thử được xóa, khách thử bị thu hồi, mã mời xuất hiện trong ảnh được đổi. Tài khoản chủ minh họa còn tồn tại. Không đưa thông tin đăng nhập minh họa hoặc khóa API vào GitHub/tài liệu.

## Hai tài liệu hoàn chỉnh

- [Báo cáo công nghệ và nguyên lý hoạt động An Nhiên](output/pdf/BAO_CAO_CONG_NGHE_AN_NHIEN.pdf): 12 trang, sơ đồ luồng đăng ký/tham gia, kiến trúc, dữ liệu, Voice, giải thích từng tính năng, bảo mật, lưu trữ và kết quả test.
- [Hướng dẫn sử dụng An Nhiên từng bước](output/pdf/HUONG_DAN_SU_DUNG_AN_NHIEN.pdf): 10 trang, ảnh từ website thật, tạo/tham gia gia đình, bữa ăn, thuốc/xét nghiệm, chat, Voice có điều kiện cấu hình, lịch sử, cài PWA và xử lý lỗi.

Toàn bộ 22 trang được render và xem lại; font tiếng Việt được nhúng, không phát hiện glyph thiếu. Tài liệu nêu rõ giới hạn lưu trữ khi dùng Render Free và `DATA_DIR` trên filesystem tạm.

## Chạy lại

`node scripts/live-test.mjs` thử website thật, tạo tài khoản minh họa và dùng hạn mức API. Có thể đặt `TEST_URL` hoặc `TEST_CHROMIUM`. `python scripts/build-documents.py` tạo hai PDF từ kết quả/ảnh ở `artifacts/live`; cài các gói trong `scripts/requirements-documents.txt`. Bản dựng hiện dùng font Arial trong Windows.
