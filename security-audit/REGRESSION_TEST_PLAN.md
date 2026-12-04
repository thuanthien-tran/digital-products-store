# CAPYGO STORE — SECURITY & FUNCTIONAL REGRESSION TEST PLAN

Execute all tests on **local / staging** with test data only (never production).

## 1. Security Verification Tests (Post-Remediation)

| Test ID | Target Finding | Test Case | Expected Result |
|---|---|---|---|
| `SEC-01` | `CAPY-001` | Log in as Admin → save cookie `T1` → change password → call `GET /api/admin/orders` with `T1` | HTTP `401 Unauthorized`; `.env` file unchanged on disk |
| `SEC-02` | `CAPY-002` | Request `GET /api/uploads/chat/<file>` without cookie; repeat with `ctv_token` | `401` without cookie; `200` + `Cache-Control: private, no-store` with cookie |
| `SEC-03` | `CAPY-003` | Send 6 failed Admin logins rotating `X-Forwarded-For` behind Nginx | 6th attempt returns `429 Too Many Requests` |
| `SEC-04` | `CAPY-004` | Send valid-secret SePay webhook with mismatched `accountNumber` | Order NOT credited; logged & rejected |
| `SEC-05` | `CAPY-005` | Call `POST /api/orders/lookup` with valid code + email | `redirectUrl` has NO `?token=`; `Set-Cookie: order_access_<id>; HttpOnly` works |
| `SEC-06` | `CAPY-006` | Call `GET /api/orders/<id>/status` and `POST /api/orders/<id>/verify` without token/cookie | `/status` hides `serials`, `providerOrderCode`, `errorMessage`; `/verify` returns `401` |
| `SEC-07` | `CAPY-007` | Call `/api/worker/muse/next` using `ADMIN_PASSWORD` when `MUSE_WORKER_SECRET` differs | HTTP `401 Unauthorized` |
| `SEC-08` | `CAPY-009` | Inspect raw SQLite row in `Serial` and `MuseVpnConfig` after insert | Stored as `iv:tag:ciphertext`, decrypted cleanly on authorized delivery |

## 2. Functional Regression Checklist (Preserve Legitimate UX)

- [ ] Storefront catalog, search, animations, responsive mobile layout load with 0 CSP/console errors.
- [ ] Local Serial product (`Muse AI 1B Token`): flexible quantity (1..50), respects stock limit, shows "Hết hàng" at 0, dispenses exact `N` unique serials on payment, shows `Copy tất cả (N)` & `Tải .txt`.
- [ ] Buff Token Muse AI: requires valid Invite Code, creates AccGiaRe Buff order, live `X/30B` progress updates on `/order/[id]`.
- [ ] Muse VIP (`muse-white` & `muse-30b`): OTP flow, Meta linked warning popup, invalid email detection, automatic AccGiaRe 30B Buff after invite code extraction.
- [ ] Admin dashboard, CTV/KTV portal (including chat image display with cookie), and Reseller `/api/v1/**` remain 100% functional.
