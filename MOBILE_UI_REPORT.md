# Giao diện sáng và minh họa cho điện thoại

## Thay đổi

- Bảng màu mint, vàng nắng, đào, tím và xanh trời; nền kem, chữ có độ tương phản rõ hơn.
- Tranh gia đình, hoa và họa tiết SVG tự vẽ, giữ nét ở các kích thước màn hình.
- Emoji trang trí có nhãn ẩn với trình đọc màn hình; nhãn chức năng vẫn bằng chữ.
- Màn Đăng nhập / Đăng ký / Nhập mã có tab minh họa, ô nhập và nút lớn hơn.
- Trang chủ có thẻ chức năng phối màu riêng, thanh điều hướng nổi và biểu tượng gia đình.
- Chat trên điện thoại có chiều cao theo viewport, gợi ý cuộn ngang; xử lý riêng màn hình thấp để nút gửi không bị thanh điều hướng che.
- Nút Aa tăng cỡ chữ hoạt động trên mobile. Tắt chuyển động minh họa khi thiết bị yêu cầu reduced motion.
- Icon cài PWA, màu theme, service worker và cache minh họa được cập nhật.

## Kiểm tra

- Đã xem ảnh chụp màn đăng nhập, trang chủ, chat, gia đình trên điện thoại và máy tính.
- 66 trường hợp trang/chiều rộng: 320, 360, 375, 390, 412, 430, 540, 700, 768, 1024, 1440 px; không tràn ngang.
- Tab Chi tiết/Chat trên điện thoại, cỡ chữ lớn, tải tranh và giao diện offline đã qua.
- Kiểm tra nút gửi không bị navbar che ở 320×568, 360×640, 375×667, 390×844 và 430×932.
- Các nhóm hồi quy family-test, voice-smoke, cough-test và error-ui-test đã qua; không đổi luồng tài khoản/gia đình hay phân quyền.
- Không có lỗi JavaScript chưa xử lý trong phiên kiểm tra bố cục.

Script: `scripts/mobile-ui-test.mjs`, có thể chạy độc lập qua `node scripts/run-tests.mjs mobile-ui-test` để dùng DB thử riêng. Có thể đặt `TEST_CHROMIUM`. Script dùng hồ sơ minh họa; ảnh và báo cáo nằm trong `artifacts/mobile-refresh`, không đưa dữ liệu thử lên GitHub. Icon PNG được tạo riêng bằng `scripts/generate-pwa-icons.mjs` từ SVG gốc.

Đây là kiểm tra Chromium với viewport giả lập; chưa xác nhận bằng thiết bị iOS/Android vật lý. Các PDF trước đó là tài liệu của bản đã kiểm tra trước đợt thay giao diện này; luồng sử dụng giữ nguyên.
