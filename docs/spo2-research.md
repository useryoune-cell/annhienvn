# SpO₂ ước lượng bằng camera: giai đoạn 2 và 3

## Đã triển khai

- Camera lấy trung bình R, G, B trên vùng ngón tay theo thời gian. Trình duyệt lấy 16 giây cuối, nội suy 25 mẫu/giây, tách thành phần nền DC và dao động AC, rồi tính `AC/DC` cho từng kênh, tỉ số đỏ/xanh lá và độ tương quan hai tín hiệu. Tín hiệu quá ngắn, bão hòa, quá yếu hoặc không đồng bộ bị loại.
- Sau lần đo mạch, người dùng thấy **đồ thị tín hiệu RGB ba kênh ngay dưới kết quả**, đặc trưng RGB và **SpO₂ ước lượng chỉ bằng điện thoại** khi tín hiệu đủ rõ và nằm trong miền dữ liệu huấn luyện. Các biểu đồ lịch sử dùng đường mảnh và lưới nhẹ cùng phong cách; kết quả có sai số trên bộ dữ liệu nghiên cứu.
- Mỗi lần đo lưu nhịp mạch và SpO₂ ước lượng trong cùng một bản ghi. Sổ của thành viên hiển thị hai biểu đồ đường màu xanh dương. Nếu thành viên chọn chia sẻ, admin nhận cập nhật ngay khi đang mở ứng dụng và thấy hai chỉ số, lời giải thích, xu hướng cùng cả hai biểu đồ trên trang tổng quan.
- `backend/spo2_calibration.py` huấn luyện mô hình hồi quy ridge có giám sát, tách tập kiểm định theo **người**, không theo từng lần đo. Dữ liệu của các mẫu điện thoại khác nhau không được gộp. Dự đoán ngoài khoảng đặc trưng đã huấn luyện bị từ chối.
- Công cụ `scripts/train_spo2_research.py` dành cho dữ liệu nghiên cứu riêng và yêu cầu tối thiểu 100 cặp đo từ 10 người, gồm 20 mẫu đối chiếu dưới 95% trên cùng mẫu điện thoại.
- Bản hiện tại dùng tín hiệu đỏ, xanh lá, tỉ số và tương quan giữa hai kênh để ước lượng; kênh xanh dương vẫn hiện trên đồ thị RGB. `scripts/train_public_spo2.py` trích 2.657 cửa sổ từ [bộ dữ liệu MIT của Hoffman và cộng sự](https://github.com/ubicomplab/oximetry-phone-cam-data), ghép nhãn SpO₂ tham chiếu và huấn luyện hồi quy ridge. Kiểm định giữ lại từng người trong 6 người cho MAE **6,536 điểm phần trăm** và RMSE **8,019 điểm phần trăm**. Mô hình được lưu tại `public/spo2-research-model.json` để tính trên trình duyệt; đặc trưng RGB được xử lý tại thiết bị.

## Giới hạn và bước tiếp theo

Mô hình đã huấn luyện trên dữ liệu công khai; sai số trên điện thoại đang dùng ứng dụng có thể khác mức báo cáo. Cảm biến, flash, tự động phơi sáng, màu da và cách đặt ngón tay đều ảnh hưởng tín hiệu. Giai đoạn 4 là thử trên nhiều người và thiết bị, rồi đối chiếu kết quả để định lượng sai số thực tế.

Không cố tạo tình trạng thiếu oxy để thu mẫu thấp. Số đối chiếu phải đến từ thiết bị phù hợp và được ghi đúng thời điểm.

## Huấn luyện lại

Tệp công khai `all_uw_data.h5` thuộc kho dữ liệu được dẫn ở trên. Đặt tệp ngoài thư mục dự án rồi chạy:

```powershell
python -m scripts.train_public_spo2 --input D:\Temp\all_uw_data.h5 --output public\spo2-research-model.json
```

Khi có bộ dữ liệu riêng trên cùng mẫu điện thoại, có thể nghiên cứu lại bằng:

```powershell
python -m scripts.train_spo2_research --database data/care.sqlite --device "Tên mẫu điện thoại" --output data/spo2_research_model.json
```

Mô hình riêng này chỉ phục vụ nghiên cứu; không tự thay thế mô hình công khai của ứng dụng.
