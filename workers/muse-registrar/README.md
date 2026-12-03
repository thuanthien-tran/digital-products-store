# CapyGo Muse.ai Auto-Registration Worker

Worker chạy độc lập bằng **Node.js + Playwright**, kết nối qua **ProtonVPN (Canada)** để tự động tạo tài khoản Muse.ai chính chủ theo đơn hàng từ web CapyGo.

## Cài đặt nhanh (Windows / VPS)

1. Bật **ProtonVPN** và kết nối tới server **Canada (CA)** (hoặc cấu hình `PROXY_URL` trong `.env`).
2. Cài dependencies & trình duyệt Chromium:
   ```bash
   cd workers/muse-registrar
   npm install
   npm run install-browser
   ```
3. Tạo file `.env` từ `.env.example`:
   ```bash
   copy .env.example .env
   ```
   Điền `CAPYGO_BASE_URL` và `MUSE_WORKER_SECRET` (khớp với `MUSE_WORKER_SECRET` hoặc `ADMIN_PASSWORD` trên web CapyGo).
4. Chạy Worker:
   ```bash
   npm start
   ```

## Luồng xử lý tự động
1. Gửi heartbeat mỗi 25s lên `/api/worker/muse/heartbeat` (web `/muse-vip` tự hiện trạng thái **Auto 24/7 Online**).
2. Nhận đơn `queued` từ `/api/worker/muse/next`.
3. Mở `https://muse.ai` trong context sạch -> điền Gmail khách hàng.
4. Chờ khách nhập **OTP 6 số** ngay trên trang đơn hàng `/order/[id]` (tối đa 10 phút, hỗ trợ **Gửi lại mã OTP**).
5. Tự động xử lý 2 nhánh sau OTP:
   - **Tài khoản mới:** Random ngày sinh > 18 tuổi (năm `1990–2003`) và tiếp tục.
   - **Tài khoản đã từng đăng nhập:** Phát hiện `"you have access..."` và bấm **Continue / Tiếp tục**.
6. Xác nhận vào được trang chính Muse.ai -> đánh dấu đơn **Hoàn tất** trên CapyGo.
