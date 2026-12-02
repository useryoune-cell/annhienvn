# An Nhiên

## Tài liệu và bản web đã kiểm tra

- Website: https://annhienvn.onrender.com/
- [Báo cáo công nghệ có sơ đồ](output/pdf/BAO_CAO_CONG_NGHE_AN_NHIEN.pdf)
- [Hướng dẫn sử dụng từng bước](output/pdf/HUONG_DAN_SU_DUNG_AN_NHIEN.pdf)
- [Kết quả kiểm tra trực tiếp trên Render](LIVE_TEST_REPORT.md)
- [Cập nhật giao diện sáng cho điện thoại](MOBILE_UI_REPORT.md): minh họa SVG, emoji, bố cục cảm ứng và kiểm tra nhiều kích thước.

Web app/PWA tiếng Việt hỗ trợ chăm sóc người cao tuổi. Dùng trên trình duyệt hoặc cài lên màn hình chính từ Chrome, Edge và Safari. Giao diện có ba mục: **Bữa ăn**, **Bạn đồng hành**, **Thuốc & xét nghiệm**.

## Chạy trên máy

Cần Node.js 24 trở lên.

```powershell
npm ci
npm start
```

Mở http://localhost:3218. Màn hình ngoài có **Đăng nhập / Đăng ký / Nhập mã gia đình**. Đăng ký chỉ nhập tên, email và mật khẩu, tạo tài khoản rồi vào trong ứng dụng; không tạo gia đình tại màn đăng ký. Khóa SkyTruong nằm trong `.env.local`, không được commit.

Trong app, vào **Gia đình của mình → Tạo gia đình**, đặt tên và nhận mã 10 ký tự. Người nhận mã chọn **Nhập mã gia đình** ở màn ngoài → nhập mã → hiện form tên/vai trò trong nhà → nhấn Enter hoặc Vào gia đình. Hồ sơ ẩn danh được tạo và tham gia ngay, không cần email, mật khẩu hoặc duyệt.

## Gia đình và phân quyền

- **Chủ gia đình:** tạo gia đình từ bên trong tài khoản, xem mã mời, đổi mã/tên gia đình, xóa thành viên, giao/gỡ quyền người quản lý. Chủ gia đình giữ quyền cao nhất.
- **Người quản lý:** quản lý thành viên thường, xem thông tin được chia sẻ; không đổi mã, tự nâng quyền hoặc xóa chủ gia đình/người quản lý khác. Người nhập mã vào ngay, không có bước phê duyệt.
- **Thành viên:** dùng tính năng với hồ sơ và lịch sử của mình. Bữa ăn/thuốc mặc định chia sẻ với người quản lý; tâm sự/voice mặc định riêng tư. Có thể thay đổi chia sẻ cho từng cuộc trò chuyện.
- Chủ/người quản lý chỉ xem nội dung thành viên đã chia sẻ, không chỉnh sửa hoặc trò chuyện thay họ. Trong Lịch sử có bộ lọc thành viên; mục Gia đình có nút Xem nhật ký.
- Mỗi gia đình được tách dữ liệu ở backend, kể cả đường dẫn ảnh/audio. Xóa thành viên thu hồi toàn bộ phiên truy cập của họ. Đổi mã không xóa người đã tham gia.
- Vai trò trong nhà như Bố/Mẹ/Con được lưu riêng với quyền owner/admin/member; nhập vai trò không tự cấp quyền quản trị. Tên hiển thị có thể trùng, mỗi hồ sơ có ID riêng.
- Mật khẩu được băm bằng scrypt với salt riêng; phiên dùng cookie HttpOnly/SameSite, Secure khi production. Hồ sơ ẩn danh được ghi nhớ trên thiết bị; đổi/xóa dữ liệu thiết bị hoặc đăng xuất rồi nhập mã sẽ tạo hồ sơ mới, không tự gộp lịch sử cũ.
- Chưa có xác minh email, gửi email khôi phục mật khẩu hoặc chuyển quyền sở hữu cao nhất. Một tài khoản hiện có tối đa một gia đình; tài khoản mới có thể chưa thuộc gia đình nào.

## Các chức năng đã xây dựng

- **Bữa ăn:** tải tối đa 4 ảnh/lượt, nén ảnh trước khi gửi, chat phân tích ảnh, ghi bữa/ngày, xác nhận mức ăn, biểu đồ 7 ngày dựa trên mức ăn đã xác nhận. Thứ tự mặc định của hai ảnh là trước và sau bữa; có thể giải thích thứ tự trong tin nhắn.
- **Bạn đồng hành:** chat tâm sự và trò chơi trí nhớ; tích hợp Voice Chat theo SDK SkyTruong, text và giọng trả về cùng một phiên; tắt mic, ngắt lời, kết thúc. Người dùng đồng ý ghi âm trước khi mở mic. Lưu giọng người dùng theo phiên, giọng AI theo phản hồi, transcript và chat; có phát lại, tải về và xóa lịch sử. Cần nhấn **Kết thúc** và đợi lưu xong trước khi đóng app.
- **Tiếng ho:** nút riêng trong màn hình đồng hành, ghi tối đa 20 giây trước khi yêu cầu nhận xét. Tắt lọc nhiễu/AGC trong chế độ này để tránh làm mất âm thanh ho. Nếu VAD không ghi nhận một lượt âm thanh, ứng dụng nói rõ chưa thể phân tích và vẫn lưu bản ghi. Đây là thử nghiệm mô tả âm thanh, chưa được kiểm chứng để phát hiện bệnh hoặc làm hệ thống cảnh báo y khoa.
- **Thuốc & xét nghiệm:** ảnh và text gửi tới Responses API, bắt buộc gọi `web_search`, hiển thị nguồn trích dẫn từ kết quả API. Hướng dẫn AI đọc tên/hàm lượng, đánh dấu chữ không rõ, kiểm tra tương tác và giải thích khoảng tham chiếu; không tự thay đổi thuốc.
- **PWA:** manifest, icon, service worker, hướng dẫn cài trên iOS/Android/desktop, vỏ ứng dụng ngoại tuyến. AI và lịch sử cần Internet. Service worker không cache API, ảnh sức khỏe hay bản ghi âm.
- **Lưu trữ:** SQLite và file trong `DATA_DIR`, kiểm tra Origin, giới hạn lượt đăng ký/đăng nhập/tham gia/chat/voice. Chỉ phiên thành viên hợp lệ được đọc dữ liệu theo quyền. Tài khoản chưa tạo/tham gia gia đình vào được ứng dụng, có lịch sử trống và nút tạo/tham gia gia đình.

## Cấu hình API

Xem `.env.example`. Tất cả khóa chỉ ở backend, không dùng tiền tố biến công khai.

| Biến | Ý nghĩa |
| --- | --- |
| `SKYTRUONG_API_KEY` | Khóa dùng chat, ảnh và research |
| `SKYTRUONG_CHAT_MODEL` | Mặc định `gpt-6.2-sol` |
| `SKYTRUONG_VOICE_API_KEY` | Tùy chọn khóa Realtime riêng; bỏ trống dùng khóa chính |
| `SKYTRUONG_VOICE_ID` | Giọng Realtime, mặc định `marin` |
| `SKYTRUONG_REALTIME_NOISE_REDUCTION` | `far_field` (mặc định) hoặc `near_field` |
| `DATA_DIR` | Nơi lưu SQLite và file, mặc định `./data` |

Đường Voice hiện dùng WebSocket trực tiếp `wss://api.skytruong.com/v1/realtime?model=gpt-realtime-2.1` với Bearer key ở máy chủ, PCM16 mono 24 kHz vào/ra và giọng `marin`. Trình duyệt dùng vé dùng một lần để nối qua WebSocket cùng website; không nhận API key. Không gọi `/voice/sessions`, `/voice/voices` hoặc yêu cầu khóa TTS riêng cho luồng này. Chi tiết: [cấu hình Voice Realtime](docs/SKYTRUONG_REALTIME.md).

Đối chiếu theo tài liệu cấu hình Sora do người dùng cung cấp ngày 02/12/2026; đây là tài liệu cho một phiên bản Sora, chưa phải tài liệu công khai chính thức của SkyTruong. Chạy `npm run check:voice` để thử bắt tay/cấu hình phiên mà không mở micro/camera. Lần thử thật với khóa hiện tại trả HTTP 403 `scope_denied`; chưa xác nhận micro/loa thật. Lỗi quyền cần kiểm tra với SkyTruong, không tự quy thành thiếu TTS. Không suy ra khả năng chẩn đoán tiếng ho từ việc API nhận được audio.

## Deploy Render từ GitHub

Repo có `render.yaml` để deploy bằng **New → Blueprint** sau khi đẩy lên GitHub. Hoặc tạo **Web Service** với:

- Runtime: Node; Node version: 24.
- Build command: `npm ci --omit=dev`.
- Start command: `npm start`.
- Health check: `/health`.
- `NODE_ENV=production`, `DATA_DIR=/var/data`.
- Thêm khóa API vào Environment trên Render; không tải `.env.local` lên GitHub.
- Gắn persistent disk tại `/var/data`. Blueprint dùng gói Starter vì Render Free không có persistent disk. Nếu chạy Free mà không thay tầng lưu trữ, lịch sử/file có thể mất sau deploy hoặc khởi động lại.
- Đăng ký tài khoản ở màn mở đầu; tạo gia đình sau khi đã vào ứng dụng. `AUTH_REQUIRED` và `APP_PASSWORD` của bản cũ không còn dùng.
- Chỉ chạy một instance khi dùng SQLite trên disk cục bộ. Muốn nhiều instance cần chuyển DB/file sang dịch vụ dùng chung.

Render cung cấp HTTPS, cần cho micro và cài PWA. Sau deploy, mở URL Render bằng Chrome/Edge, chọn **Cài ứng dụng**; iOS dùng Safari → Chia sẻ → Thêm vào Màn hình chính. Không cần xuất APK để cài PWA từ trình duyệt.

## Kiểm tra

```powershell
npm run check
npx playwright install chromium
node scripts/smoke.mjs
node scripts/voice-smoke.mjs
node scripts/cough-test.mjs
node scripts/error-ui-test.mjs
node scripts/production-test.mjs
node scripts/family-test.mjs
node scripts/system-test.mjs
```

Chạy từng script với app đang mở và `TEST_URL` trỏ tới app. Test tự đăng ký tài khoản rồi tạo gia đình bằng hai thao tác riêng. `smoke.mjs`/`system-test.mjs` gọi API thật cho ảnh và research, có dùng hạn mức. `family-test.mjs` kiểm tra luồng tài khoản trước/phòng sau, vào ẩn danh bằng mã không duyệt, hai gia đình, phân quyền, thu hồi phiên, chia sẻ và riêng tư. Các test Voice/cough mô phỏng provider, không kiểm chứng khả năng chẩn đoán. Có thể đặt `TEST_CHROMIUM` để dùng Chromium đã cài.

Ảnh chụp kiểm tra nằm trong `artifacts/`, dữ liệu và khóa đều được loại khỏi Git.

Chạy `npm test` để tự mở máy chủ và DB kiểm thử riêng, chạy toàn bộ rồi dọn dữ liệu giả lập. Xem `FAMILY_TEST_REPORT.md` cho bản có tài khoản gia đình; `TEST_REPORT.md` ghi kết quả giai đoạn trước.

## Nâng cấp từ bản dùng chung lịch sử

Khởi động tự thêm bảng tài khoản/gia đình và cột phân quyền, giữ nguyên dữ liệu cũ. Lịch sử cũ chưa có chủ sở hữu được giữ trong DB nhưng không tự gán hoặc công khai cho gia đình mới. Không cần xóa disk hoặc DB khi deploy.

Khi nâng cấp từ bản cũ có chờ duyệt, hồ sơ pending được chuyển sang active để áp dụng luồng vào ngay. Tài khoản, gia đình và phiên đã có vẫn dùng được; vai trò trong nhà của hồ sơ cũ mặc định trống.
