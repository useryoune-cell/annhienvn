# An Nhiên khác gì so với công cụ AI tạo sinh đa dụng

An Nhiên là ứng dụng chăm sóc gia đình sử dụng mô hình AI tạo sinh qua SkyTruong. Dự án chưa xây dựng hoặc huấn luyện mô hình nền tảng riêng. Vì vậy, khác biệt cần được chứng minh ở cách tổ chức dữ liệu, quy trình sử dụng và hỗ trợ người chăm sóc, thay vì tuyên bố AI hiểu bệnh tốt hơn một mô hình đa dụng.

Bảng này so sánh An Nhiên với cách dùng một công cụ chat AI đa dụng trong tác vụ chăm sóc gia đình. Một công cụ AI khác vẫn có thể xây thêm các khả năng tương tự; đây không phải khẳng định các tính năng chỉ An Nhiên mới có.

| Tiêu chí | Cách dùng công cụ chat AI đa dụng | An Nhiên hiện có trong mã nguồn |
| --- | --- | --- |
| Mục tiêu | Trả lời nhiều loại câu hỏi theo yêu cầu | Quy trình tập trung vào ăn uống, tâm sự, thuốc và xét nghiệm trong gia đình |
| Công nghệ AI | Dùng mô hình sinh văn bản, hiểu ảnh hoặc âm thanh | Cũng sử dụng mô hình tạo sinh; gọi API SkyTruong, không có mô hình nền tảng tự huấn luyện |
| Danh tính gia đình | Người dùng thường phải mô tả ai đang được chăm sóc trong hội thoại | Tài khoản, phòng gia đình, mã mời, tên/vai trò và ID thành viên; phân biệt chủ phòng, admin, thành viên |
| Lưu dữ liệu sức khỏe | Nội dung thường nằm trong tin nhắn hoặc tệp; tùy công cụ có thêm tính năng riêng | Có nhật ký bữa ăn và bản ghi tâm trạng, triệu chứng, thuốc, xét nghiệm theo ngày và người tạo |
| Phân biệt dữ liệu và suy luận | Người dùng cần tự kiểm tra nhận xét do AI tạo ra | Tỷ lệ ăn và điểm tâm trạng do thành viên xác nhận/tự nhập; không tự chuyển lời AI thành số đo sức khỏe |
| Theo dõi theo thời gian | Người dùng thường phải tổng hợp lại dữ liệu hoặc đưa bảng vào để nhờ phân tích | Admin có biểu đồ, bảng, lọc người và khoảng ngày; ngày thiếu dữ liệu được để trống |
| Phối hợp người chăm sóc | Một cuộc trò chuyện riêng chưa tự tạo thành quy trình chăm sóc cả gia đình | Admin xem thông tin được chia sẻ của nhiều thành viên và mở bản ghi gốc để đối chiếu |
| Quyền riêng tư | Cơ chế chia sẻ và tổ chức tùy sản phẩm | Cách ly gia đình tại API; tâm sự mặc định riêng tư; admin không sửa/xóa thay chủ nội dung |
| Ăn uống | Có thể nhận xét ảnh hoặc tư vấn nếu người dùng yêu cầu | Thêm ảnh trước/sau bữa, nhật ký và mức khẩu phần xác nhận; biểu đồ dựa trên số đã ghi, không tự tính calo chính xác từ ảnh |
| Thuốc và xét nghiệm | Có thể giải thích và tra cứu; chất lượng tùy model và dữ liệu | Luồng Y tế yêu cầu tra cứu web, hiển thị nguồn; có nơi ghi thuốc/chỉ số riêng để theo dõi. Chưa có kho tương tác thuốc được thẩm định riêng |
| Tinh thần | Có thể trò chuyện, động viên và hướng dẫn trò chơi | Tâm sự kết hợp lịch sử và điểm tâm trạng tự nhập; chưa có mô hình chẩn đoán tâm lý hoặc bài đánh giá nhận thức chuẩn hóa |
| Âm thanh | Nhiều sản phẩm AI đa dụng đã có giọng nói; đây không phải điểm độc quyền | Có đọc text bằng giọng thiết bị và mã tích hợp Realtime 2.1. Realtime thật hiện trả 403 scope_denied với khóa đang thử |
| Tiếng ho | Một số mô hình có thể nhận âm thanh, nhưng điều đó không chứng minh khả năng chẩn đoán | Có luồng ghi và nhận xét thận trọng, lưu audio; chưa kiểm định mô hình ho, còn phụ thuộc Voice thật |
| Truy cập | Tùy sản phẩm: web hoặc ứng dụng riêng | Web/PWA cài từ trình duyệt, nút lớn, khung chat rộng, chọn ảnh hoặc chụp ảnh để gửi |
| Thông báo chủ động | Tùy sản phẩm và công cụ tích hợp | Chưa triển khai thông báo cho admin; hiện mới đánh dấu bản ghi cần quan tâm trên dashboard |

## Cách phát biểu khi giới thiệu dự án

“An Nhiên ứng dụng AI tạo sinh vào chăm sóc gia đình, kết hợp trao đổi đa phương thức với nhật ký sức khỏe có cấu trúc, phân quyền giữa các thành viên và bảng theo dõi cho người chăm sóc. AI hỗ trợ giải thích; số liệu theo dõi dựa trên bản ghi được xác nhận và có nguồn đối chiếu.”

Không nên giới thiệu là AI chẩn đoán bệnh riêng, hệ thống dự đoán Alzheimer/Parkinson/đột quỵ qua giọng nói, công cụ phát hiện viêm phổi qua tiếng ho, hoặc nền tảng gửi cảnh báo tự động đã hoàn tất. Những tuyên bố đó chưa được chứng minh bởi chức năng hiện có.

## Điểm khác biệt cần chứng minh khi đánh giá

1. Người lớn tuổi có thực hiện được tác vụ gửi ảnh, ghi bữa ăn và cập nhật tâm trạng với ít thao tác hơn không.
2. Admin có tìm và hiểu diễn biến của thành viên nhanh hơn so với đọc nhiều cuộc chat rời rạc không.
3. Biểu đồ có truy về đúng người, ngày, số liệu gốc và quyền chia sẻ không.
4. Nội dung AI có nguồn, nêu đúng phần không chắc chắn và tránh biến nhận xét thành chẩn đoán không.

Đây là các tiêu chí đề xuất để đánh giá, chưa phải kết quả nghiên cứu hoặc thử nghiệm lâm sàng của dự án.

Đối chiếu mã nguồn và tình trạng kiểm thử ngày 02/12/2026: `family.mjs`, `server.mjs`, `health.mjs`, `realtime.mjs`, `public/app.js`, `public/health.js`, `public/read-aloud.js` và các tài liệu chức năng trong `docs/`.
