# SkyTruong Realtime 2.1 cho An Nhiên

Đối chiếu ngày 02/12/2026 theo hướng dẫn cấu hình Sora mà người dùng cung cấp. Tài liệu đó dành cho một bản Sora cụ thể và tự nêu chưa tìm được hướng dẫn công khai độc lập từ SkyTruong; không coi đây là bằng chứng mọi API key đều có quyền Voice.

## Cấu hình

Trong `.env.local` khi phát triển, hoặc Environment của Render:

```dotenv
SKYTRUONG_API_KEY=DIEN_KHOA_CUA_BAN
SKYTRUONG_VOICE_MODEL=gpt-realtime-2.1
SKYTRUONG_VOICE_ID=marin
SKYTRUONG_REALTIME_NOISE_REDUCTION=far_field
```

- Khóa chính dùng cho cả text và Voice. Có thể đặt `SKYTRUONG_VOICE_API_KEY` nếu được cấp khóa Voice riêng; để trống thì dùng khóa chính.
- `near_field` phù hợp micro gần miệng; mặc định `far_field`.
- Endpoint được cố định ở máy chủ: `wss://api.skytruong.com/v1/realtime?model=gpt-realtime-2.1`.
- Không cần `OPENAI_API_KEY` hoặc `SKYTRUONG_TTS_API_KEY` cho đường này. Những biến `openai_*`/`REALTIME_URL` trong Sora không tự áp dụng cho ứng dụng Node này.
- Model Voice đang cố định `gpt-realtime-2.1`; cấu hình model chat vẫn độc lập.

## Luồng web

```mermaid
sequenceDiagram
    participant U as Người dùng
    participant B as Trình duyệt
    participant S as Máy chủ An Nhiên
    participant P as SkyTruong Realtime 2.1
    U->>B: Đồng ý lưu âm thanh và bật mic
    B->>S: Xin vé nối Voice (cookie đăng nhập)
    S-->>B: URL WebSocket nội bộ, vé 60 giây dùng một lần
    B->>S: Nối WebSocket cùng website
    S->>P: WebSocket với Authorization Bearer key
    P-->>S: session.created
    S->>P: session.update, marin, PCM 24 kHz, server VAD tắt
    P-->>B: session.updated (qua máy chủ)
    B->>S: PCM16 24 kHz, chốt câu tại trình duyệt
    S->>P: append, commit, response.create
    P-->>B: Transcript và audio PCM 24 kHz (qua máy chủ)
    B->>S: Lưu transcript, audio và bản ghi người dùng
```

Browser không đặt được header Bearer tùy ý như ứng dụng Python desktop nên cần WebSocket proxy. Vé ràng buộc phiên đăng nhập, thành viên, cuộc trò chuyện và Origin; không dùng được để bật mic vào nội dung chia sẻ của người khác. Tối đa một cuộc gọi/thành viên, mỗi cuộc 5 phút; kiểm tra lại phiên và quyền định kỳ. Browser không được đổi model, giọng hoặc chỉ dẫn của phiên sau khi nối.

AudioWorklet thu ở 48 kHz rồi giảm mẫu còn 24 kHz. Đầu ra Realtime 24 kHz được Web Audio phát và lưu WAV đúng sample rate, không dùng nhầm 48 kHz của gateway cũ. Text lấy từ transcript audio và vẫn lưu vào hội thoại.

**Khác với Sora:** bản web hiện phân đoạn bằng ngưỡng năng lượng tại trình duyệt (tối thiểu 80 ms tiếng, 600 ms im lặng, đoạn tối đa 30 giây), không sử dụng thư viện WebRTC VAD desktop của Sora. Nhiễu nền, giọng nhỏ và âm thanh ho có thể ảnh hưởng việc chốt câu; cần thử thực tế trước khi điều chỉnh ngưỡng. Không khẳng định đây là công cụ phân tích bệnh qua tiếng ho.

## Kiểm tra

```powershell
npm run check:voice
node scripts/run-tests.mjs realtime-test voice-smoke cough-test
```

- `check:voice` gọi **endpoint thật**, thử bắt tay và cấu hình; không mở mic/camera, không phát thử giọng. Kết quả gần nhất: `{"connected":false,"httpStatus":403,"code":"scope_denied"}`.
- `realtime-test` dùng WebSocket provider mô phỏng, kiểm tra Bearer ở backend, vé/cookie/Origin, cấu hình PCM 24 kHz, chốt câu, chặn browser sửa chỉ dẫn và ánh xạ event.
- `voice-smoke` dùng micro/browser và provider mô phỏng, kiểm tra transcript, audio, lưu và tải lại; xác minh WAV AI có sample rate 24 kHz.
- Chỉ xác nhận Voice hoạt động thật sau khi endpoint cho phép phiên và thử micro/loa trên thiết bị.

## Vấn đề còn lại

HTTP 403 `scope_denied` trả từ chính WebSocket SkyTruong với khóa hiện tại. Cần kiểm tra quyền Realtime/model/quota của khóa và tài khoản ở SkyTruong. Việc API text/ảnh hoạt động không chứng minh WebSocket Realtime được cấp quyền. Không ghi khóa vào log hoặc Git.

Đọc phản hồi chat/ảnh/y tế ngoài cuộc gọi vẫn dùng giọng thiết bị (Web Speech), độc lập với Realtime. Không lưu âm thanh Web Speech thành tệp; cơ chế lưu audio Realtime vẫn giữ riêng.

Push/deploy mã không tự cấp thêm quyền API. Cần chạy lại `check:voice` sau khi SkyTruong cập nhật quyền cho khóa.
