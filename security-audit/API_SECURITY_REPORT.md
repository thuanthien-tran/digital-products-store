# CAPYGO STORE — API SECURITY REPORT (OWASP API TOP 10)

## 1. API Inventory Summary (77 Route Handlers)

| Route Group | Count | Auth Control | Rate Limit | Status / Key Findings |
|---|---:|---|---|---|
| `/api/admin/**` (excl. `/auth`) | 43 | `middleware.ts` + explicit `verifyAdminRequest()` | Login only (5/15m) | Strong auth coverage; `CAPY-001` (non-revocable JWT, `.env` rewrite) |
| `/api/admin/auth` | 1 | Public Login + Origin check + scrypt | 5/15m per IP | `CAPY-003` (`X-Forwarded-For` leftmost IP spoofable) |
| `/api/ctv/**` | 6 | `verifyCtvRequest()` (PIN JWT) | 8/15m on `/auth` | `CAPY-001` (30d non-revocable JWT), `CAPY-003` (default PIN `888888`) |
| `/api/v1/**` | 3 | `x-api-key` + `timingSafeEqual` + `resellerId` isolation | None | Strong tenant isolation; add per-key rate limiting |
| `/api/orders` & `/api/muse-vip/orders` | 2 | Public (validated email, qty, stock, idempotency) | 15/1m on muse-vip | Server-side pricing verified; add `X-Real-IP` fix |
| `/api/orders/[id]/{status,otp,verify}` | 3 | `verifyOrderAccess` on `otp` & serials in `status` | 12/1m on `otp` & `verify` | `CAPY-006` (`verify` & metadata in `status` missing ownership gate) |
| `/api/orders/lookup` | 1 | Two-factor (`code` + `email` or `inviteCode`) | 15/1m per IP | `CAPY-005` (`?token=` in redirectUrl) |
| `/api/webhooks/sepay` | 1 | `SEPAY_WEBHOOK_KEY` constant-time | None (webhook) | `CAPY-004` (`accountNumber` mismatch warn-only) |
| `/api/telegram/webhook` | 1 | `TELEGRAM_WEBHOOK_SECRET` constant-time | None (webhook) | Fail-closed in prod — Good |
| `/api/worker/muse/**` | 4 | `verifyWorkerSecret` | None | `CAPY-007` (`===` instead of `timingSafeEqual`, falls back to `ADMIN_PASSWORD`) |
| `/api/cron/sync` | 1 | `CRON_SECRET` constant-time / Admin Bearer | Cooldown 10–3600s | CSRF-safe (no cookie auth on GET) — Good |
| `/api/uploads/**` | 5 | None (Public) | None | **`CAPY-002`: `/api/uploads/chat/[filename]` MUST require auth!** |
| `/api/store/**`, `/api/site-settings`, `/api/coupons/preview`, `/api/analytics/**` | 6 | Public read/ping | Partial | No secret leakage found |

---

## 2. OWASP API Security Top 10 (2023) Mapping

- **API1 (BOLA / IDOR):** Reseller orders isolated by `resellerId`; customer serials gated by `order_access_<id>`. **Gap:** `/api/uploads/chat/[filename]` (`CAPY-002`) and partial metadata on `/api/orders/[id]/status` (`CAPY-006`).
- **API2 (Broken Authentication):** Strong `scrypt` & HS256 JWT. **Gap:** No JWT revocation (`CAPY-001`), default CTV PIN `888888` (`CAPY-003`).
- **API3 (Broken Object Property Level Authorization):** API responses generally select explicit fields; `OrderStatus` masks `inviteCode` when unauthorized.
- **API4 (Unrestricted Resource Consumption):** In-memory rate limits exist on sensitive routes, but `X-Forwarded-For` spoofing weakens them (`CAPY-003`) and `/api/v1/**` lacks rate limits.
- **API5 (BFLA):** 100% of `/api/admin/**` routes explicitly verify admin privileges.
- **API6 (Unrestricted Access to Sensitive Business Flows):** Order creation, coupon reservation, and Muse OTP have rate limits and idempotency keys.
- **API7 (SSRF):** `/api/admin/providers/test` calls `adapter.validateHost(cleanBaseUrl)` before outbound `fetch`. Recommend ensuring private IP ranges (`127.0.0.0/8`, `169.254.169.254`, `10.0.0.0/8`, `192.168.0.0/16`) are blocked in every adapter's `validateHost`.
- **API8 (Security Misconfiguration):** Missing CSP/COOP/CORP (`CAPY-008`), `.env` rewrite (`CAPY-001`).
- **API9 (Improper Inventory Management):** Clean route surface; no debug/test endpoints exposed.
- **API10 (Unsafe Consumption of APIs):** External provider responses are validated with timeouts and error handling; `fulfillment.ts` safely handles provider failures without losing customer orders.
