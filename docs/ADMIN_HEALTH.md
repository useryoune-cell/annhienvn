# Tổng quan sức khỏe gia đình

Yêu cầu chốt ngày 02/12/2026: chủ gia đình và admin cần theo dõi sức khỏe thể chất, tinh thần của thành viên bằng biểu đồ và bảng có căn cứ. Chức năng thông báo sẽ bàn và triển khai sau.

## Đã triển khai

- Vào **Gia đình**: chủ gia đình/admin thấy **Tổng quan dành cho admin** trước phần quản lý thành viên.
- Lọc cả gia đình/một thành viên, 7 ngày, 30 ngày hoặc khoảng ngày tùy chọn (tối đa 366 ngày).
- Thẻ từng người: số bữa đã ghi, tâm trạng tự đánh giá gần nhất và thời điểm cập nhật trong kỳ. Đánh dấu bản ghi tâm trạng 1–2/5 hoặc triệu chứng tự đánh giá nặng, kèm ngày và đề nghị hỏi thăm.
- Biểu đồ lượng ăn (% khẩu phần đã xác nhận), tâm trạng tự đánh giá (1–5), số bản ghi triệu chứng theo ngày; bảng chi tiết đối chiếu.
- Xét nghiệm: mỗi tên chỉ số/đơn vị có biểu đồ riêng; bảng giữ giá trị, đơn vị, cận dưới/cận trên người dùng nhập từ phiếu.
- Thuốc: bảng tên, ngày và ghi chú liều/lịch theo đơn. Không coi việc khai thuốc là bằng chứng đã uống thuốc.
- Danh sách hội thoại gốc để mở lại ảnh bữa ăn, đơn thuốc, xét nghiệm, phản hồi và nguồn tra cứu.
- Mỗi thành viên có form nhập tâm trạng, triệu chứng, thuốc hoặc kết quả xét nghiệm; xem/xóa bản ghi của chính mình. Không nhập thay thành viên khác.

## Cách dùng

1. Thành viên vào **Gia đình → Cập nhật sức khỏe của tôi**.
2. Chọn loại thông tin, ngày và nhập các trường liên quan. Ngày mặc định theo giờ Việt Nam/Thái Lan (UTC+7).
3. Nếu muốn admin xem, đánh dấu **Chia sẻ bản ghi này với chủ gia đình và admin**, rồi lưu. Mặc định bản ghi mới là riêng tư.
4. Admin vào **Gia đình → Tổng quan dành cho admin**, chọn người/khoảng thời gian rồi bấm **Xem báo cáo**.
5. Vuốt ngang bảng trên điện thoại để xem các cột còn lại; mở hội thoại gốc khi cần xem tài liệu.

## Nguyên tắc dữ liệu

- Dùng lượng ăn đã xác nhận từ nhật ký bữa ăn và các bản ghi sức khỏe có cấu trúc. Chưa tự trích thuốc/chỉ số/tâm trạng từ chat bằng AI.
- Tâm trạng là tự đánh giá, không phải điểm sàng lọc trầm cảm hoặc chẩn đoán tâm lý.
- Ngày không ghi nhận để trống, không điền số 0. Không tự coi thành viên ít cập nhật là khỏe hoặc nguy hiểm.
- Các điểm ăn uống, tâm trạng và xét nghiệm là trung bình các bản ghi cùng ngày, cùng người; xem từng giá trị gốc ở bảng. Triệu chứng đếm bản ghi, không suy thành tần suất ho thực tế.
- Không gộp các đơn vị xét nghiệm khác nhau hoặc tạo một điểm sức khỏe chung. Khoảng tham chiếu từ phiếu, không tự áp một chuẩn cho mọi người.
- Admin chỉ thấy dữ liệu được chia sẻ và dữ liệu của chính mình; không xem bản ghi riêng tư của người khác. Quyền được kiểm tra tại API, không chỉ ẩn giao diện.
- Dữ liệu và danh sách thành viên cách ly theo gia đình. Thành viên bị xóa không còn xuất hiện trong tổng quan.
- Đây là trang tổng quan trong app; chưa có thông báo đẩy, nhắc thuốc tự động hay báo cáo PDF xuất từ trang này.

## Kiểm thử

`node scripts/run-tests.mjs health-test` dùng cơ sở dữ liệu thử riêng: kiểm tra quyền chủ/admin/thành viên, chia sẻ, cách ly gia đình, xóa bản ghi của chính mình, bộ lọc, đầu vào sai, biểu đồ/bảng, nhập từ giao diện và bố cục 320/390/768/1440 px. Nhóm kiểm thử được thêm vào `npm test`.

Sau khi cập nhật từ GitHub, cần kiểm tra lại trang tổng quan trên bản deploy thực tế.
