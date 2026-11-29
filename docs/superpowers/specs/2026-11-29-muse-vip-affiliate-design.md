# Muse VIP Affiliate Storefront (`/muse-vip`) — Short Design

## Intent & Context
Khách hàng muốn mở bán thử nghiệm 3 gói Muse AI lấy nguồn từ Affiliate API `https://accgiare.id.vn/api/v1/affiliate` trên một **trang bán thử riêng (`/muse-vip`)** và **tab quản trị riêng (`/admin/muse-vip`)** hoàn toàn độc lập, không làm ảnh hưởng đến web bán hàng hiện tại (`/`, `/san-pham`, `/buff-muse`, Navbar, Footer, `/api/orders`). Giá bán do Admin tùy chỉnh trực tiếp.

## Approaches Considered
1. **Hướng A — Nhập trực tiếp vào Gian hàng chính:** Dễ dùng lại `/san-pham`, nhưng vi phạm yêu cầu "tab riêng không làm ảnh hưởng tới web".
2. **Hướng B — Trang bán thử riêng cho khách (`/muse-vip`) + Tab Admin (`/admin/muse-vip`) [Được chọn]:** Cô lập hoàn toàn sản phẩm (`visibility: "hidden"`) và endpoint tạo đơn (`/api/muse-vip/orders`) khỏi catalog công khai và `/api/orders`, trong khi vẫn tái sử dụng VietQR, SePay đối soát và `/order/[id]`.
3. **Hướng C — Chỉ tạo công cụ Admin đặt nội bộ:** Không cho khách tự vào link mua thử qua VietQR.

## Architecture & Data Model (No Schema Migration Required)
- **Provider Connection (`ProviderConnection`):** Lưu `provider = "accgiare"`, `baseUrl = "https://accgiare.id.vn/api/v1/affiliate"`, `apiKeyEncrypted` mã hóa AES-256-GCM qua `encryptSecret` (không hardcode key trong code/Git). Hỗ trợ cấu hình và test số dư trực tiếp tại `/admin/muse-vip` (và nhận diện trong `/admin/providers`).
- **Hidden Catalog Isolation (`Product` + `Variant` + `SourceProduct`):**
  - 1 `Product` riêng: `slug = "muse-vip-affiliate-trial"`, `visibility = "hidden"`, `editorialStatus = "published"`. Tất cả query gian hàng công khai (`getStoreData`, `/api/store/catalog`, `/product/[slug]`, `/api/v1/products`, `/api/admin/price-list`, `/api/orders`) đều lọc `visibility = "public"`, đảm bảo 0% lộ ra web chính.
  - 3 `Variant` gắn `provider = "accgiare"`, `connectionId`, và `sourceProductId` trỏ tới 3 `SourceProduct.externalId`:
    1. `var-muse-1b-kbh` (`Muse AI 1 Tỷ Token`, sỉ mặc định `1.000đ`, bán mặc định `1.500đ`, `deliveryType = "serials"`, cho phép số lượng >= 1).
    2. `e0797f84-5efd-47e8-b470-6f350e070aee` (`Tạo Tài Khoản Muse Trắng (Chính chủ)`, sỉ mặc định `15.000đ`, bán mặc định `20.000đ`, `deliveryType = "service"`, `minQuantity = 1`, `maxQuantity = 1`, bắt buộc nhập Gmail).
    3. `8a6c10de-30ce-4160-8bac-5cbf58af5c30` (`Tạo Tài Khoản Muse + buff 30B (Chính chủ)`, sỉ mặc định `60.000đ`, bán mặc định `75.000đ`, `deliveryType = "service"`, `minQuantity = 1`, `maxQuantity = 1`, bắt buộc nhập Gmail).
  - Admin tùy chỉnh tên hiển thị, giá bán (`priceCents`), giá gạch (`compareAtPriceCents`), giới hạn SL và trạng thái bật/tắt của từng gói tại `/admin/muse-vip`.
- **Checkout & Fulfillment Flow:**
  - `POST /api/muse-vip/orders` chỉ chấp nhận biến thể thuộc `muse-vip-affiliate-trial`, kiểm tra email khách, số lượng min/max, trạng thái kích hoạt & đồng bộ giá từ DB, tạo `Order` + `OrderItem` + cookie `order_access_<id>` rồi chuyển khách qua `/order/[id]` quét VietQR.
  - Khi SePay / `/api/orders/[id]/status` xác nhận thanh toán đủ, `fulfillOrder` chạy nhánh `isAccgiare`:
    - Idempotent: kiểm tra đã có `Serial` hoặc tag `[ACCGIARE_ORDER:...]` trong `order.note` để không đặt trùng đơn API (kèm `clientOrderId = "${order.code}-${item.id}"`).
    - Nếu là đơn mới: gọi `POST /orders` sang `accgiare.id.vn` truyền `{ variantId, quantity, clientOrderId, customerEmail }`.
    - Nếu trả về `deliverables`: lưu từng dòng vào `Serial(status: 'sold')` và chuyển `Order.status = 'paid'`.
    - Nếu gói `service` chưa trả `deliverables` ngay (chờ OTP / xử lý bên `accgiare.id.vn`): lưu tag `[ACCGIARE_ORDER:orderId|#orderNumber]` + `AdminNotification`, giữ `Order.status = 'processing'` để `/api/orders/[id]/status` tự kiểm tra `GET /orders/:orderId` ở các nhịp poll kế tiếp và `OrderStatus` hiển thị hướng dẫn liên hệ Admin/OTP cho khách.

## Testing Scope
- Verify `tsc --noEmit`, ESLint, và test API an toàn `0đ` (`GET /wallet`, `GET /products`, kiểm tra validate checkout `/api/muse-vip/orders`). Không tự ý trừ tiền ví `POST /orders` (`1.000đ`) khi chưa có lệnh trực tiếp từ chủ shop.
