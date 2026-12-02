# Hiếu AI — setup và chạy ứng dụng

Backend dùng Python 3.12/FastAPI/SQLite. Giao diện dùng HTML/CSS/JavaScript và PWA.

## 1. Cài môi trường

Cài Python 3.12, mở terminal tại thư mục dự án.

**Windows (PowerShell):**

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
Copy-Item .env.example .env.local
```

**Linux/macOS:**

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
cp .env.example .env.local
```

Chỉ sao chép cấu hình khi chưa có `.env.local`, tránh ghi đè cấu hình đang sử dụng.

## 2. Cấu hình API

Mở `.env.local`, điền khóa vào `SKYTRUONG_API_KEY`. Không đưa file này lên GitHub.

```dotenv
PORT=3218
APP_ENV=development
DATA_DIR=./data
SKYTRUONG_API_KEY=DIEN_KHOA_CUA_BAN
SKYTRUONG_BASE_URL=https://api.skytruong.com/v1
SKYTRUONG_CHAT_MODEL=gpt-6.2-sol
SKYTRUONG_VOICE_API_KEY=
SKYTRUONG_VOICE_ID=marin
SKYTRUONG_REALTIME_NOISE_REDUCTION=far_field
```

`SKYTRUONG_VOICE_API_KEY` để trống sẽ dùng khóa chính. Voice dùng `gpt-realtime-2.1`; khóa phải có quyền Realtime. Nếu gặp `403 scope_denied`, cần kiểm tra quyền với SkyTruong.

Voice sử dụng giao thức OpenAI Realtime qua provider SkyTruong: backend Python kết nối `wss://api.skytruong.com/v1/realtime?model=gpt-realtime-2.1` với Bearer key. Trình duyệt chỉ kết nối proxy cùng website bằng vé dùng một lần, không nhận API key. `session.update` dùng `output_modalities: ["audio"]` để nhận giọng nói kèm transcript, giọng `marin`, PCM16 mono 24 kHz hai chiều và bản chép lời tiếng Việt. VAD ở trình duyệt điều khiển `commit`/`response.create`; khi ngắt lời, dừng phát, hủy phản hồi và gửi `conversation.item.truncate` theo thời lượng thực sự đã nghe. Audio/transcript được lưu qua API lịch sử của app.

Tài liệu giao thức đối chiếu: [Realtime conversations](https://developers.openai.com/api/docs/guides/realtime-conversations) và [Realtime client events](https://developers.openai.com/api/reference/resources/realtime/client-events). Model và endpoint vẫn do SkyTruong cung cấp; mức tương thích cần kiểm tra với provider.

## 3. Chạy ứng dụng

**Windows:**

```powershell
.venv\Scripts\python server.py
```

**Linux/macOS:**

```bash
.venv/bin/python server.py
```

Mở http://localhost:3218. Kiểm tra tại http://localhost:3218/health; kết quả có `status: ok` và `backend: python`. Nhấn `Ctrl+C` để dừng.

Đăng ký tài khoản, vào app rồi tạo gia đình để lấy mã mời. Người được mời nhập mã gia đình, nhập tên/vai trò để tham gia ngay.

Dữ liệu nằm trong `DATA_DIR`, gồm `care.sqlite` và thư mục `uploads`. Backend cũ trong `legacy/node/` chỉ để đối chiếu; khởi động bản hiện tại bằng `server.py`.

## 4. Kiểm thử (tùy chọn)

Cài thêm Node.js 24 trở lên để chạy công cụ kiểm thử. Không cần Node để chạy server Python trực tiếp.

```powershell
npm ci
npx playwright install chromium
npm test
npm run check:voice
```

`npm test` dùng cơ sở dữ liệu tạm; một số kiểm tra gọi API thật và cần khóa hợp lệ. Kiểm tra Voice mô phỏng không xác nhận microphone/loa thật. `check:voice` chỉ thử kết nối và cấu hình phiên với nhà cung cấp.

## 5. Deploy Render

Push mã nguồn lên GitHub rồi tạo **Web Service** từ repo, hoặc dùng Blueprint với `render.yaml`.

| Thiết lập | Giá trị |
|---|---|
| Runtime | Python |
| Python version | `3.12.10` |
| Build command | `pip install -r requirements.txt` |
| Start command | `python server.py` |
| Health check | `/health` |
| `APP_ENV` | `production` |
| `SKYTRUONG_API_KEY` | Nhập khóa trong Environment của Render |
| `DATA_DIR` | `/var/data` khi đã gắn persistent disk tại đây |

Render tự cấp `PORT` và HTTPS. Chạy một instance/một worker với cấu hình SQLite hiện tại.

`render.yaml` dùng gói Starter và disk 1 GB. Render Free không có persistent disk; SQLite và file cục bộ có thể mất sau restart/deploy. Cần persistent disk hoặc dịch vụ lưu trữ bền vững để giữ dữ liệu.

Nếu service Node cũ không cho đổi runtime, tạo service Python mới. URL `onrender.com` và disk không tự chuyển theo. Trước khi chuyển dữ liệu:

1. Tạm ngừng ghi ở bản cũ.
2. Sao lưu SQLite bằng backup API/công cụ hỗ trợ WAL; sao lưu cả `uploads`. Không chỉ copy file SQLite đang có ghi.
3. Khôi phục DB dưới tên `care.sqlite` và thư mục `uploads` vào `DATA_DIR` của service mới; nhập lại biến môi trường.
4. Kiểm tra `/health`, tài khoản cũ, lịch sử, file và phân quyền trước khi chuyển người dùng sang bản mới. Giữ bản sao lưu và service cũ đến khi kiểm tra xong.

Sau deploy, mở `/health` để xác nhận backend Python. Dùng Chrome/Edge để cài PWA; trên iPhone dùng Safari → Chia sẻ → Thêm vào Màn hình chính. Microphone cần HTTPS hoặc localhost.
