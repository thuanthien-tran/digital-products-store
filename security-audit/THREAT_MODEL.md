# CAPYGO STORE — THREAT MODEL (STRIDE) & ROLE MATRIX

## 1. Real User Roles & Permission Matrix

| Capability | Guest (Unauth) | Verified Order Owner (`accessToken`) | CTV / KTV (`ctv_token`) | Reseller Partner (`x-api-key`) | Admin (`admin_token`) | Muse Worker (`x-worker-secret`) |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| Browse catalog / prices | Yes | Yes | Yes | Yes (`/api/v1/products`) | Yes | No |
| Create order | Yes | Yes | Yes | Yes (Reseller-scoped) | Yes | No |
| View order serials / credentials | **No** | **Yes (own paid order)** | No | **Yes (own resellerId)** | Yes | No |
| Submit / Resend / Cancel Muse OTP | **No** | **Yes (own order)** | No | No | Yes | No |
| View CTV price list / notes / KTV chat | No | No | **Yes** | No | Yes | No |
| View KTV chat attachments (`/api/uploads/chat/*`) | **YES (BUG: CAPY-002)** | **YES (BUG)** | Yes | **YES (BUG)** | Yes | No |
| Manage products, serials, orders, VPN, policies | No | No | No | No | **Yes** | No |
| Claim/update MuseRegJob & read VPN configs | No | No | No | No | No | **Yes** |

---

## 2. STRIDE Threat Analysis

| STRIDE | Target Asset | Threat Scenario | Current Control | Identified Weakness | Priority |
|---|---|---|---|---|---|
| **Spoofing** | Admin / CTV Login | Brute-force Admin password or 6-digit CTV PIN (`888888`) | `checkLoginRateLimit` (5/15m Admin, 8/15m CTV) | `X-Forwarded-For` first-IP trust allows spoofing (`CAPY-003`); default PIN `888888`; no MFA (`CAPY-011`) | **P1** |
| **Spoofing** | SePay Webhook | Forged payment webhook or wrong bank account credit | `SEPAY_WEBHOOK_KEY` constant-time check + `transactionId` unique | `accountNumber` mismatch only logs warning instead of rejecting (`CAPY-004`) | **P2** |
| **Tampering** | Pricing / Order Total | Client tampers price, negative quantity, or coupon | Server recomputes `unitPriceCents * quantity`, validates `validateQuantity` | None confirmed (recently fixed `"1B"` serial-vs-buff routing collision) | Verified Safe |
| **Tampering** | Admin `.env` File | Password change injects newline/quotes into `.env` | None on `.env` string replacement | `change-password` writes raw plaintext `ADMIN_PASSWORD` to `.env` (`CAPY-001`) | **P1** |
| **Repudiation** | Admin Actions | Disputed price change, manual order override, or serial deletion | Console logs & partial Telegram alerts | No dedicated immutable Admin Audit Log table (`CAPY-012`) | **P3** |
| **Info Disclosure** | KTV Chat Uploads | Unauthenticated access to internal chat screenshots | Regex filename check only | No auth check + `Cache-Control: public, immutable` (`CAPY-002`) | **P1** |
| **Info Disclosure** | Order Access Token | Token leaked via URL `?token=` in browser history / Referer / logs | `HttpOnly` cookie also set | Query param `?token=` still issued by `/api/orders/lookup` (`CAPY-005`) | **P2** |
| **Info Disclosure** | SQLite Backup / Disk | Compromise of `store.db` exposes 100+ stock accounts & VPN keys | OS file permissions (unverified) | `Serial.content` & `MuseVpnConfig.content` stored plaintext (`CAPY-009`) | **P2** |
| **Denial of Service** | Order Verify / Rate Limiter | Unauthenticated flood of `/api/orders/[id]/verify` or login map OOM | Per-IP in-memory rate limit | `verify` bypasses bank cache without order token (`CAPY-006`); `loginAttempts` map has no eviction (`CAPY-010`) | **P2/P3** |
| **Elevation of Privilege** | Compromised Admin Session | Stolen JWT stays valid 24h even after password change | 24h JWT expiry | Stateless JWT has no `tokenVersion` revocation (`CAPY-001`) | **P1** |
