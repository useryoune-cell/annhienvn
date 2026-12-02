# Giao diện trò chuyện và đọc phản hồi

Chốt ngày 02/12/2026:

- Các mục chat dùng không gian rộng, không có nút gợi ý. Nút Hướng dẫn / Bữa ăn / Voice nằm phía đối diện tên An Nhiên ngay trong đầu khung chat; bấm mở chi tiết, có nút quay lại trò chuyện. Bỏ thanh tab độc lập phía trên và ẩn chân trang thương hiệu ở các màn chat để dành chiều cao cho nội dung. Lề khung chat trên điện thoại giảm còn 4 px mỗi bên.
- Tâm sự có mic lớn ở giữa khi chưa có hội thoại. Chạm mic mở cấu hình Voice và phần đồng ý lưu âm thanh; chưa tự bật mic khi vào trang. Khi có lịch sử, mic được đặt giữa phía trên ô nhập.
- Phản hồi AI mới từ chat Tâm sự, bữa ăn/ảnh và y tế tự đọc bằng Web Speech của trình duyệt. Có bật/tắt tự đọc, dừng đọc, đọc lại từng phản hồi.
- Chọn giọng tiếng Việt nếu thiết bị cung cấp; chia phản hồi dài thành nhiều đoạn, đọc tuần tự. Không tự đọc lịch sử khi mở lại app. Dừng đọc khi chuyển mục, gửi câu mới, mở Voice, đăng xuất hoặc phát bản ghi.
- Nếu trình duyệt chặn phát giọng, hiển thị yêu cầu chạm Đọc lại. Khả năng và chất lượng giọng đọc phụ thuộc trình duyệt, giọng đã cài và thiết bị. Không cam kết giọng tiếng Việt có sẵn trên mọi máy.

## Gửi ảnh

Bấm biểu tượng camera ở bất kỳ khung chat nào để mở hai lựa chọn:

- **Chọn ảnh trong máy:** chọn một hoặc nhiều ảnh, xem trước, thêm lời nhắn rồi bấm gửi.
- **Mở camera:** gọi giao diện chụp ảnh của thiết bị qua `capture="environment"`; chụp bằng camera sau nếu trình duyệt hỗ trợ. Sau khi xác nhận ảnh trong giao diện camera, app tự gửi ảnh cùng lời nhắn/ảnh đã đính kèm. Hủy chụp không gửi nội dung.

Trình duyệt máy tính hoặc thiết bị không hỗ trợ `capture` có thể mở hộp chọn tệp thay vì camera. Cần thử camera thật trên Android/iPhone; kiểm thử tự động mới xác nhận thuộc tính yêu cầu chụp và đường xử lý ảnh, chưa xác nhận phần cứng camera. Giữ giới hạn 4 ảnh/lượt và giữ bản nháp nếu gửi lỗi.

## Phân biệt hai đường âm thanh

1. **Đọc phản hồi văn bản:** Web Speech, không cần quyền TTS của SkyTruong. Text vẫn lưu vào lịch sử như trước. Âm thanh tổng hợp của Web Speech không xuất thành file lưu máy chủ.
2. **Voice Realtime 2.1:** giữ đường nhận âm thanh và phản hồi audio qua SkyTruong, lưu audio theo cơ chế đã có. Chưa xác minh kết nối thật thành công với khóa hiện tại; không thay bằng Web Speech để giả làm phiên Realtime đã hoạt động.

## Kiểm thử

- `read-aloud-test`: cả ba mục, đọc đủ phản hồi dài, lựa chọn ngôn ngữ, bật/tắt, đọc lại, dừng, thông báo khi bị chặn và không đọc lịch sử. Bộ tổng hợp giọng được mô phỏng; chưa xác nhận nghe bằng loa điện thoại thật.
- `mobile-ui-test`: 66 bố cục trang/kích thước, mic mở đúng phần Voice, chữ lớn, không tràn ngang, nút gửi không bị thanh điều hướng che.
- `voice-smoke`, `cough-test`: hồi quy đường Realtime mô phỏng và lưu audio.

Cần kiểm thử camera, micro và loa trên thiết bị thật sau khi cập nhật bản deploy từ GitHub.
