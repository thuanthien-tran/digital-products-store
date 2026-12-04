# CAPYGO STORE — PAYMENT, BUSINESS LOGIC & DELIVERY SECURITY REPORT

## 1. Pricing & Coupon Integrity (Verified Strong)
- **Server-side pricing:** `app/api/orders/route.ts` and `app/api/muse-vip/orders/route.ts` always query `variant.priceCents` from SQLite and compute `unitPriceCents * item.quantity` server-side. Client-submitted prices/totals are ignored.
- **Quantity bounds:** `validateQuantity` rejects non-integers, `<= 0`, and `> 50` (and `> 5` for Buff Token). Consolidated `variantQtyMap` prevents split-item quantity bypass.
- **Stock checks:** Local `serials` products check `variant._count.serials < totalQty` before order creation and re-verify atomically during fulfillment.

## 2. Order State Machine & Concurrency
- **States:** `pending` → `partially_paid` → `processing` → `paid` (fulfilled) | `cancelled` | `refunded`.
- **Terminal state invariant:** `fulfillOrder` explicitly blocks `cancelled` and `refunded` orders from ever being fulfilled or resurrected (`lib/fulfillment.ts:106`).
- **Atomic serial claiming:** `lib/fulfillment.ts:530-553` uses a 3-attempt FIFO retry loop (`updateMany({ where: { id: { in: serialIds }, status: 'available' }, data: { status: 'sold', orderItemId } })`) preventing double-dispensing under concurrent payments.
- **Atomic Buff lock:** `BuffFulfillment` uses a unique constraint on `orderItemId` + atomic status transition (`pending`/`failed` → `submitting`) preventing duplicate AccGiaRe/ShopTool API charges.
- **Serial revocation invariant:** `releaseOrderSerials` guarantees disclosed serials from paid/processing/refunded orders are never returned to sellable inventory.

## 3. VietQR & SePay Webhook Review
- **Strengths:**
  - Fail-closed if `SEPAY_WEBHOOK_KEY` is missing (`500`).
  - Constant-time comparison (`timingSafeEqual`) across `x-api-key`, `sepay-token`, and `Authorization`.
  - Mandatory `transactionId` + unique DB constraint on `Payment.transactionId` prevents replay attacks.
  - Rejects outgoing transfers (`transferType !== "in"`) and invalid amounts (`< 1000` or `> 1,000,000,000` or non-integer).
  - Transactional payment recording (`prisma.$transaction`) before fulfillment.
- **Weaknesses Found:**
  1. **`CAPY-004` (Medium):** `accountNumber` mismatch against `BANK_ACCOUNT_NUMBER` only logs a warning instead of rejecting (`sepay/route.ts:158-164`).
  2. **Substring Fallback Risk (Low):** `resolveOrderCode` fallback scans 20 recent pending orders with `normalizedContent.includes(ord.code)` — safe given `AG[A-Z0-9]{6}` format, but should only match word-bounded or exact `AG[A-Z0-9]{6}` codes.

## 4. Digital Product Delivery Security
- **Strengths:**
  - Serials are only returned when `isPaid && hasOrderAccess` (`orders/[id]/status/route.ts:204-205`).
  - `Cache-Control: private, no-store, max-age=0, must-revalidate` prevents CDN caching of delivered credentials.
  - `order.accessToken` uses 192-bit cryptographic entropy (`crypto.randomBytes(24).toString("hex")`).
- **Weaknesses Found:**
  1. **`CAPY-005` (Medium):** `?token=` query string returned in `/api/orders/lookup` redirect URL.
  2. **`CAPY-009` (Medium):** `Serial.content` stored plaintext in SQLite `store.db`.
