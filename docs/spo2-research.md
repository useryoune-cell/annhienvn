# Nghiên cứu SpO₂ bằng camera: giai đoạn 2 và 3

## Đã triển khai

- Camera lấy trung bình R, G, B trên vùng ngón tay theo thời gian. Trình duyệt lấy 16 giây cuối, nội suy 25 mẫu/giây, tách thành phần nền DC và dao động AC, rồi tính `AC/DC` cho từng kênh, tỉ số đỏ/xanh lá và độ tương quan hai tín hiệu. Tín hiệu quá ngắn, bão hòa, quá yếu hoặc không đồng bộ bị loại.
- Sau lần đo mạch, người dùng thấy đặc trưng RGB, đồ thị ba kênh màu và **ước lượng SpO₂ thử nghiệm chỉ bằng điện thoại** khi tín hiệu nằm trong miền dữ liệu huấn luyện. Không dùng kết quả này để quyết định chăm sóc hay cảnh báo admin.
- `backend/spo2_calibration.py` huấn luyện mô hình hồi quy ridge có giám sát, tách tập kiểm định theo **người**, không theo từng lần đo. Dữ liệu của các mẫu điện thoại khác nhau không được gộp. Dự đoán ngoài khoảng đặc trưng đã huấn luyện bị từ chối.
- Công cụ `scripts/train_spo2_research.py` dành cho dữ liệu nghiên cứu riêng và yêu cầu tối thiểu 100 cặp đo từ 10 người, gồm 20 mẫu đối chiếu dưới 95% trên cùng mẫu điện thoại.
- Để có bản thử nghiệm hiện tại, `scripts/train_public_spo2.py` trích 2.657 cửa sổ RGB từ [bộ dữ liệu MIT của Hoffman và cộng sự](https://github.com/ubicomplab/oximetry-phone-cam-data), ghép nhãn SpO₂ tham chiếu và huấn luyện hồi quy ridge. Kiểm định giữ lại từng người trong 6 người cho MAE **6,449 điểm phần trăm** và RMSE **7,994 điểm phần trăm**. Mô hình được lưu tại `public/spo2-research-model.json` để tính trên trình duyệt; đặc trưng RGB không phải gửi lên dịch vụ AI.

## Chưa thể kết luận

Mô hình đã huấn luyện trên dữ liệu công khai, **chưa được kiểm định trên mẫu điện thoại của ứng dụng này**. Camera RGB và đèn flash trắng không cung cấp hai bước sóng đỏ/hồng ngoại đã hiệu chuẩn như máy đo SpO₂ chuyên dụng. Khác biệt cảm biến, flash, tự động phơi sáng, màu da và cách đặt ngón tay có thể làm sai số trên điện thoại thực lớn hơn mức báo cáo. Giai đoạn 4 vẫn cần kiểm thử trên nhiều người và thiết bị với phép đo tham chiếu trước khi dùng cho mục đích sức khỏe.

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
