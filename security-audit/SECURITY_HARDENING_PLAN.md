# CAPYGO STORE — SECURITY HARDENING PLAN & PATCH PROPOSALS

> **Status:** Awaiting User Approval (Phase 5). No source code or production infrastructure has been modified.

---

## Phase A — Critical & High Protection (Immediate — 1 to 2 Days)

### A1. Fix `CAPY-001` (JWT Revocation + Remove `.env` Plaintext Rewrite)
- **Patch:**
  1. Remove lines 84–98 (`.env` rewrite block) from `app/api/admin/auth/change-password/route.ts`.
  2. Add `tokenVersion Int @default(1)` to `Admin` (and `ctvTokenVersion` in `SiteSettings`).
  3. Increment `tokenVersion` on password/PIN change; include `tv` in JWT payload and verify in `verifyAdminToken` / `verifyCtvRequest`.
- **Risk / Rollback:** Existing admin/CTV sessions must log in once after deploy. Rollback via git revert.

### A2. Fix `CAPY-002` (Protect Internal KTV Chat Attachments)
- **Patch:**
  1. Add `if (!(await verifyCtvRequest(req))) return new NextResponse("Unauthorized", { status: 401 })` at top of `app/api/uploads/chat/[filename]/route.ts`.
  2. Change `Cache-Control` to `private, no-store, max-age=0`.
  3. Move new chat uploads to `storage/private/chat/` (outside `public/`) and block `/uploads/chat/` in Nginx.

### A3. Fix `CAPY-003` (Harden IP Extraction & CTV PIN)
- **Patch:**
  1. Update `lib/rate-limit.ts` `getClientIp()` to prefer `cf-connecting-ip` / `x-real-ip` (set by Nginx `$remote_addr`), and apply to `admin/auth/route.ts` and `orders/lookup/route.ts`.
  2. In `app/api/ctv/auth/route.ts`, refuse default `"888888"` in production unless explicitly configured.

---

## Phase B — Application Hardening (Short-Term — 3 to 5 Days)

- **B1 (`CAPY-004`):** Reject SePay webhooks when `BANK_ACCOUNT_NUMBER` is set and `accountNumber` does not match.
- **B2 (`CAPY-005`):** Return clean `/order/${order.id}` from `/api/orders/lookup` (using `HttpOnly` cookie only).
- **B3 (`CAPY-006`):** Gate `providerOrderCode`, `errorMessage`, `museJob` details on `/api/orders/[id]/status` behind `hasOrderAccess`, and require `verifyOrderAccess` on `POST /api/orders/[id]/verify`.
- **B4 (`CAPY-007`):** Use `timingSafeEqualStr` in `verifyWorkerSecret`, require dedicated `MUSE_WORKER_SECRET` (remove `ADMIN_PASSWORD` fallback), and remove hardcoded legacy fallback secrets from `lib/crypto.ts`.
- **B5 (`CAPY-008`):** Add `Content-Security-Policy-Report-Only`, `COOP: same-origin`, `CORP: same-site` in `next.config.ts`.
- **B6 (`CAPY-009`):** Encrypt `Serial.content` and `MuseVpnConfig.content` with AES-256-GCM (`encryptSecret`/`decryptSecret`), remove `prisma db push` from `package.json` `build` script, and add Muse models to `prisma/schema.prisma`.

---

## Phase C — VPS & Infrastructure Hardening (Host-Level — Requires SSH Maintenance Window)

1. **OS Security Updates:** Apply the **85 pending Ubuntu security updates** (`sudo apt update && sudo apt upgrade`) observed in SSH login banner.
2. **SSH Hardening:** Disable SSH password authentication (`PasswordAuthentication no`, SSH key only) and disable root login (`PermitRootLogin no`) + install `fail2ban`.
3. **Firewall (UFW):** Allow only `22/tcp` (or custom SSH port), `80/tcp`, `443/tcp`; ensure Next.js (`3000`) and WireProxy (`28900–28999`) bind strictly to `127.0.0.1`.
4. **Nginx Hardening:** Set `proxy_set_header X-Real-IP $remote_addr; proxy_set_header X-Forwarded-For $remote_addr;`, deny `/uploads/chat/`, and set `client_max_body_size 10m;`.
5. **File Permissions:** `chmod 600 /var/www/capygo/.env /var/lib/capygo/store.db` owned strictly by `capygo:capygo`.

---

## Phase D — Long-Term Security (Ongoing)

- Add `AdminAuditLog` table (`CAPY-012`), increase min admin password to 12+ chars & add TOTP MFA (`CAPY-011`).
- Automate daily encrypted SQLite backups (`sqlite3 .backup` + `gpg`/`age` encryption) to offsite storage (Cloudflare R2 / Backblaze B2) with monthly restore drills.
- Add CI security gate (`pnpm audit --prod`, `tsc --noEmit`, `eslint`, Gitleaks secret scan).
