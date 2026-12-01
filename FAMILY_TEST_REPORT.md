# Tài khoản trước, tạo gia đình trong app — 02/12/2026

## Luồng hiện tại

1. Màn ngoài: **Đăng nhập / Đăng ký / Nhập mã gia đình**.
2. Đăng ký tên/email/mật khẩu chỉ tạo tài khoản → vào ứng dụng, chưa có gia đình.
3. Trong app: **Gia đình của mình → Tạo gia đình** → đặt tên → nhận mã; người tạo có quyền chủ cao nhất.
4. Người thân: nhập mã trước → hiện form tên/vai trò → Enter hoặc Vào gia đình → tự tạo hồ sơ ẩn danh và tham gia ngay. Không email, mật khẩu hoặc chờ duyệt.
5. Vai trò trong nhà được lưu riêng với quyền quản trị. Chủ vẫn có thể đổi mã, xóa thành viên và giao/gỡ quyền quản lý.

## Kiểm thử

`npm test` chạy trên máy chủ và DB tạm riêng, kiểm tra cả API và giao diện.

| Nhóm | Phạm vi |
| --- | --- |
| Đăng ký | Chỉ tạo tài khoản, không tự tạo room dù request có familyName; trùng email hoặc đăng ký đồng thời không tạo hai tài khoản |
| Tài khoản chưa có gia đình | Đăng nhập, vào app, lịch sử trống và CTA tạo gia đình; tài khoản/phiên còn sau restart trước khi tạo phòng |
| Tạo gia đình bên trong | Giao diện đăng ký không có ô tên gia đình; vào app rồi mới có form tạo gia đình; tạo xong có mã và quyền owner; không tạo trùng |
| Mã → hồ sơ ẩn danh | Kiểm tra mã không tạo hồ sơ/phiên; nhập tên/vai trò rồi Enter mới tạo; active ngay, không phê duyệt; reload giữ cùng hồ sơ |
| Vai trò trong nhà | Lưu Bà/Mẹ/Con độc lập; gửi role=owner trong request không cấp quyền quản trị; hồ sơ trùng tên có ID riêng |
| Phân quyền | Hai gia đình không đọc lẫn dữ liệu/file; chủ không xem tâm sự riêng tư; dữ liệu được chia sẻ chỉ đọc; thu hồi chia sẻ chặn cả audio |
| Quản lý | Giao/gỡ admin, bảo vệ chủ cao nhất, đổi mã chặn mã cũ, xóa thành viên thu hồi phiên |
| Hồi quy chăm sóc | Chat, ảnh, research có nguồn, nhật ký, đọc đơn/xét nghiệm qua API thật; lưu/xóa, lỗi mạng, bố cục và PWA |
| Voice | Kiểm thử mô phỏng mic, transcript, audio AI và lưu/nghe lại; Voice thật vẫn phụ thuộc scope/TTS của SkyTruong |
| Production | Cookie Secure/HttpOnly/SameSite, mật khẩu scrypt, dữ liệu còn sau restart; dữ liệu cũ không tự gán cho gia đình mới |

Ảnh chụp luồng mới nằm trong `artifacts/entry-corrected-mobile.png`, `account-before-family.png`, `anonymous-join-profile.png`. Dữ liệu kiểm thử được cô lập và dọn sau suite.

## Giới hạn

- Hồ sơ ẩn danh gắn phiên trên thiết bị; vào lại từ thiết bị mới tạo hồ sơ mới, không tự gộp lịch sử.
- Chưa có xác minh email, khôi phục mật khẩu qua email hoặc chuyển quyền chủ cao nhất.
- Render Free có thể mất DB/file sau restart hoặc deploy; cần lưu trữ bền vững để giữ tài khoản/lịch sử.
- Chưa xác thực khả năng phân tích bệnh từ giọng/tiếng ho hay cài PWA trên điện thoại thật.

Mô hình cũ tự tạo gia đình khi đăng ký và chờ chủ duyệt đã được bỏ. Khi nâng cấp, các hồ sơ cũ đang pending chuyển active, dữ liệu hiện có được giữ lại.
