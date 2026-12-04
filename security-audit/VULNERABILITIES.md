# CAPYGO STORE — DETAILED VULNERABILITY CATALOG

> **Legend:** All sensitive values redacted. No source code has been modified.

---

## P1 — HIGH SEVERITY FINDINGS

### CAPY-001: Non-Revocable Admin/CTV JWT Sessions & Plaintext `.env` Rewrite on Password Change
1. **Vulnerability ID:** `CAPY-001`
2. **Name:** Stateless Non-Revocable JWT Sessions + Unsafe Plaintext `.env` File Rewrite
3. **Severity:** **P1 — High**
4. **CVSS v3.1:** `7.5` (`AV:N/AC:H/PR:L/UI:N/S:U/C:H/I:H/A:N`)
5. **CWE:** `CWE-613` (Insufficient Session Expiration), `CWE-256` (Plaintext Storage of Password), `CWE-74` (Env Injection)
6. **OWASP:** A07:2021 Identification and Authentication Failures / API2:2023
7. **Verification Status:** **Confirmed Vulnerability**
8. **Files:** `lib/auth.ts`, `app/api/admin/auth/change-password/route.ts`
9. **Functions:** `createAdminToken`, `verifyAdminToken`, `createCtvToken`, `verifyCtvToken`, `POST`
10. **Lines:** `lib/auth.ts:14-34, 61-76`; `app/api/admin/auth/change-password/route.ts:77-105`
11. **Endpoint:** `POST /api/admin/auth/change-password`, `POST /api/ctv/auth`
12. **Conditions:** Admin changes password after suspected compromise, or CTV PIN is rotated.
13. **Root Cause:** JWTs carry only `{ username, role }` (or `{ role: 'ctv' }`) with no `tokenVersion` / `pwdAt` check against DB. Additionally, `change-password` writes `ADMIN_PASSWORD="${newPassword}"` in plaintext directly into `.env` via unescaped regex replace.
14. **Evidence (Redacted):** `change-password/route.ts:89-93` replaces `ADMIN_PASSWORD=...` with raw `newPassword` and writes `.env` back to disk; `verifyAdminToken` only verifies signature & `exp`.
15. **Technical Impact:** Stolen Admin tokens remain valid for up to 24h after password reset; stolen CTV tokens remain valid for up to 30 days even after PIN change or disabling CTV portal. Special characters (`"`, `\n`) in new password can corrupt `.env`.
16. **Business Impact:** Inability to immediately evict a hijacked Admin or former CTV/KTV staff member.
17. **Financial Impact:** High (unauthorized price/order/serial manipulation during remaining token window).
18. **Remediation:**
    - Remove `.env` file rewriting from `change-password/route.ts` (rely exclusively on `prisma.admin.passwordHash`).
    - Add `tokenVersion` (or `passwordUpdatedAt`) to `Admin` and `SiteSettings` (for CTV), embed `tv` in JWT, and verify against a short-TTL (5–10s) cached DB value or direct SQLite lookup.
    - Check `ctvAccessEnabled` inside `verifyCtvRequest`.
19. **Temporary Mitigation:** Rotate `JWT_SECRET` and restart `capygo-web` immediately if a token compromise is suspected.
20. **Patch Proposal:** See `SECURITY_HARDENING_PLAN.md` (Phase A).
21. **Regression Test:** Change password → assert old `admin_token` returns `401` on `/api/admin/orders`; assert `.env` is untouched.
22. **Functional Risk:** Low (existing sessions will rightly require re-login after password change).
23. **Rollback:** Revert `lib/auth.ts` and `change-password/route.ts`.
24. **Priority:** **Immediate (Phase A)**.

---

### CAPY-002: Unauthenticated & Publicly Cached Internal KTV-Admin Chat Attachments
1. **Vulnerability ID:** `CAPY-002`
2. **Name:** Missing Authentication & Public Caching on `/api/uploads/chat/[filename]`
3. **Severity:** **P1 — High**
4. **CVSS v3.1:** `7.5` (`AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N`)
5. **CWE:** `CWE-306` (Missing Authentication for Critical Function), `CWE-524` (Information Exposure Through Caching)
6. **OWASP:** A01:2021 Broken Access Control / API1:2023
7. **Verification Status:** **Confirmed Vulnerability**
8. **File:** `app/api/uploads/chat/[filename]/route.ts`
9. **Function:** `GET`
10. **Lines:** `7-41`
11. **Endpoint:** `GET /api/uploads/chat/[filename]`
12. **Conditions:** Any unauthenticated user requests a chat image URL (or CDN caches it).
13. **Root Cause:** Route validates filename regex (`SAFE_CHAT_FILENAME_REGEX`) and serves file from `public/uploads/chat` without calling `verifyCtvRequest(req)` or `verifyAdminRequest(req)`, and sets `Cache-Control: public, max-age=31536000, immutable`. Also stored inside `public/` so Nginx/Next static serving can bypass the API route entirely if directly requested at `/uploads/chat/<filename>`.
14. **Evidence:** `app/api/uploads/chat/[filename]/route.ts:7-41` has zero auth calls and returns `Cache-Control: public`.
15. **Technical Impact:** Leakage of internal KTV-Admin screenshots (which frequently contain customer order details, payment receipts, OTPs, or account credentials).
16. **Business Impact:** Customer PII & internal operational data exposure.
17. **Financial Impact:** Medium–High (reputation & potential credential leakage from support screenshots).
18. **Remediation:**
    - Require `await verifyCtvRequest(req)` (which accepts both KTV and Admin) on `GET /api/uploads/chat/[filename]`.
    - Move private chat uploads outside `public/` (e.g., `storage/private/chat/`).
    - Change header to `Cache-Control: private, no-store, max-age=0`.
19. **Temporary Mitigation:** Add auth check + `Cache-Control: private, no-store` immediately and block `/uploads/chat/` in Nginx.
20. **Patch Proposal:** See `SECURITY_HARDENING_PLAN.md` (Phase A).
21. **Regression Test:** Request `/api/uploads/chat/<valid-file>` without cookie → expect `401`; with `ctv_token` or `admin_token` → expect `200` + `Cache-Control: private, no-store`.
22. **Functional Risk:** Low (KTV & Admin browsers automatically send `HttpOnly` cookies on `<img>` requests to same-origin `/api/uploads/chat/...`).
23. **Rollback:** Restore previous route handler.
24. **Priority:** **Immediate (Phase A)**.

---

### CAPY-003: Spoofable `X-Forwarded-For` Rate Limiting & Weak Default CTV PIN (`888888`)
1. **Vulnerability ID:** `CAPY-003`
2. **Name:** Client-Spoofable IP Rate Limit Bypass + Weak Default CTV PIN
3. **Severity:** **P1 — High**
4. **CVSS v3.1:** `7.3` (`AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:L/A:L`)
5. **CWE:** `CWE-307` (Improper Restriction of Excessive Authentication Attempts), `CWE-798` (Weak Default Credential)
6. **OWASP:** A07:2021 / API4:2023 Unrestricted Resource Consumption
7. **Verification Status:** **Confirmed Configuration Weakness / Vulnerability**
8. **Files:** `lib/rate-limit.ts`, `app/api/admin/auth/route.ts`, `app/api/ctv/auth/route.ts`, `app/api/orders/lookup/route.ts`
9. **Functions:** `getClientIp`, `POST`
10. **Lines:** `lib/rate-limit.ts:34-43`; `app/api/admin/auth/route.ts:34-37`; `app/api/ctv/auth/route.ts:29`
11. **Endpoints:** `POST /api/admin/auth`, `POST /api/ctv/auth`, `POST /api/orders/lookup`, `POST /api/orders`
12. **Conditions:** Reverse proxy (Nginx) appends client IP to `X-Forwarded-For` instead of overwriting it, or app is reachable directly.
13. **Root Cause:** `x-forwarded-for.split(",")[0]` trusts the **leftmost** (attacker-controlled) header value. Additionally, `ctvPin` defaults to `"888888"` when unset in DB.
14. **Evidence:** `lib/rate-limit.ts:35-38` and `admin/auth/route.ts:34-35` read `split(",")[0]`; `ctv/auth/route.ts:29` uses `settings?.ctvPin || "888888"`.
15. **Technical Impact:** Attacker can rotate spoofed `X-Forwarded-For` headers to bypass brute-force protection on Admin login, CTV PIN, and Order Lookup.
16. **Business Impact:** Unauthorized CTV portal access or Admin password brute-force.
17. **Financial Impact:** Medium–High.
18. **Remediation:**
    - Prefer `cf-connecting-ip` (if behind Cloudflare) or `x-real-ip` set strictly by Nginx (`proxy_set_header X-Real-IP $remote_addr; proxy_set_header X-Forwarded-For $remote_addr;`), or use the **rightmost** untrusted hop.
    - Add username-based + global rate limiting in addition to IP.
    - Fail-closed if `ctvPin` is unset or still `"888888"` in production (require Admin to configure a strong PIN).
19. **Temporary Mitigation:** Enforce `proxy_set_header X-Forwarded-For $remote_addr;` in Nginx and change CTV PIN in `/admin/settings` to a random 10+ char value.
20. **Patch Proposal:** See `SECURITY_HARDENING_PLAN.md` (Phase A).
21. **Regression Test:** Send 6 login attempts with different `X-Forwarded-For` headers through Nginx → 6th must return `429`.
22. **Functional Risk:** None if Nginx sets `X-Real-IP` accurately.
23. **Rollback:** Revert `getClientIp`.
24. **Priority:** **Immediate (Phase A)**.

---

## P2 — MEDIUM SEVERITY FINDINGS

### CAPY-004: SePay Webhook `accountNumber` Mismatch Only Logs Warning
- **Severity:** P2 — Medium | **CWE:** `CWE-345` | **OWASP:** API6 / Payment Security | **Status:** Confirmed
- **Location:** `app/api/webhooks/sepay/route.ts:158-164`
- **Root Cause:** When `BANK_ACCOUNT_NUMBER` is configured and incoming `accountNumber` does not match, the code logs a warning and continues crediting the order.
- **Impact:** If SePay account is connected to multiple bank accounts (e.g., personal/test account), a transfer to a non-store account with a matching order code could still fulfill an order.
- **Remediation:** Reject mismatched `accountNumber` with HTTP `200 { success: false, ignored: true, reason: "account_mismatch" }` (or `400`) when `BANK_ACCOUNT_NUMBER` is set.

### CAPY-005: Order `accessToken` Exposed in URL Query String (`?token=...`)
- **Severity:** P2 — Medium | **CWE:** `CWE-598` | **OWASP:** A01 / A02 | **Status:** Confirmed
- **Location:** `app/api/orders/lookup/route.ts:107-109`, `lib/order-auth.ts:37-48`
- **Root Cause:** Lookup API returns `redirectUrl = /order/${order.id}?token=...` even though it already sets the `HttpOnly` cookie `order_access_${order.id}` on line 120.
- **Impact:** Order bearer token leaks into browser history, server/Nginx logs, and screenshots shared by customers.
- **Remediation:** Redirect to clean `/order/${order.id}` (relying on the `HttpOnly` cookie) and only accept `?token=` for legacy links while stripping it immediately via `window.history.replaceState`.

### CAPY-006: Unauthenticated Order Status Metadata & `/verify` External Bank API Amplification
- **Severity:** P2 — Medium | **CWE:** `CWE-200`, `CWE-400` | **OWASP:** API3 / API4 | **Status:** Confirmed
- **Location:** `app/api/orders/[id]/status/route.ts:161-209`, `app/api/orders/[id]/verify/route.ts:8-78`
- **Root Cause:** `/status` returns `totalCents`, `totalPaid`, `providerOrderCode`, and `errorMessage` without `hasOrderAccess`; `/verify` invokes `reconcileOrderPayment(order.id, { bypassCache: true })` without verifying `verifyOrderAccess`.
- **Impact:** Order metadata disclosure if `order.id` is known, and potential rate-limit exhaustion against Timo/SePay bank polling.
- **Remediation:** Require `hasOrderAccess` to return `providerOrderCode` / `errorMessage` / `museJob` details, and require `verifyOrderAccess` (or stricter rate limit) on `POST /api/orders/[id]/verify`.

### CAPY-007: Legacy Hardcoded Fallback Keys in `lib/crypto.ts` & Non-Timing-Safe Worker Secret
- **Severity:** P2 — Medium | **CWE:** `CWE-798`, `CWE-208` | **OWASP:** A02:2021 | **Status:** Confirmed
- **Location:** `lib/crypto.ts:59-64`, `lib/muse-reg-job.ts:52-64`
- **Root Cause:** `decryptSecret` retains hardcoded `'demo_jwt_secret_key_change_in_production_2024'` in production candidate keys; `verifyWorkerSecret` uses `===` (non-constant-time) and falls back to `ADMIN_PASSWORD`.
- **Remediation:** Remove hardcoded fallback secrets from `lib/crypto.ts` in production (after verifying all DB secrets are re-encrypted under `ENCRYPTION_SECRET`). Require dedicated `MUSE_WORKER_SECRET` and compare with `timingSafeEqualStr`.

### CAPY-008: Missing `Content-Security-Policy` (CSP), `COOP`, and `CORP` Headers
- **Severity:** P2 — Medium | **CWE:** `CWE-693` | **OWASP:** A05:2021 | **Status:** Configuration Weakness
- **Location:** `next.config.ts:3-9`
- **Remediation:** Deploy `Content-Security-Policy-Report-Only` first (allowing `img.vietqr.io`, self, data/blob for `html-to-image`), verify zero violations, then enforce. Add `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Resource-Policy: same-site`.

### CAPY-009: Plaintext `Serial.content` & WireGuard Private Keys in SQLite + Destructive `npm run build`
- **Severity:** P2 — Medium | **CWE:** `CWE-312` | **OWASP:** A02 / A05 | **Status:** Confirmed
- **Location:** `prisma/schema.prisma` (`Serial`), `lib/muse-vpn-config.ts`, `package.json:7`
- **Root Cause:** Stock credentials (`Serial.content`) and WireGuard VPN `.conf` private keys are stored plaintext in `store.db`. Also `package.json` `build` script runs `prisma db push`, which threatens to drop raw-SQL tables (`MuseRegJob`, `MuseVpnConfig`, `MuseWorkerStatus`, `MuseRegPolicy`).
- **Remediation:** Encrypt `Serial.content` and `MuseVpnConfig.content` at rest with existing `encryptSecret()`/`decryptSecret()` (AES-256-GCM). Remove `prisma db push` from `npm run build` and add the 4 Muse models to `prisma/schema.prisma`.

---

## P3 — LOW & P4 — INFORMATIONAL FINDINGS

- **`CAPY-010` (P3 — Low, `CWE-400`):** `loginAttempts` Map in `lib/auth.ts:102` has no stale-entry eviction (unlike `lib/rate-limit.ts`). Add periodic cleanup or unify onto `checkRateLimit`.
- **`CAPY-011` (P3 — Low, `CWE-521`):** Minimum Admin password length is 6 chars (`change-password/route.ts:42`) and no TOTP MFA exists for Admin. Increase minimum to 12+ chars and plan TOTP MFA.
- **`CAPY-012` (P3 — Low, `CWE-778`):** No dedicated immutable `AdminAuditLog` table recording actor, action, target, before/after values, and timestamp for price/order/serial/settings mutations.
- **`CAPY-013` (P4 — Info, SCA):** `pnpm audit` reports 4 advisories (`cross-spawn` critical on Windows, `minimatch` moderate x2, 1 high), **ALL in `devDependencies`** (`eslint` / `eslint-config-next`). `pnpm audit --prod` reports **0 known vulnerabilities**.
- **`CAPY-014` (P4 — Info, Not Tested):** VPS OS updates (99 pending updates observed in SSH banner including 85 security updates!), Nginx config, UFW firewall, SSH password auth (currently password-enabled!), `store.db` file permissions, and offsite encrypted backups were **not directly audited** from local source code and require host-level hardening (see `SECURITY_HARDENING_PLAN.md` Phase C).
