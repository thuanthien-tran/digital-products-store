# CAPYGO STORE — EXECUTIVE SECURITY SUMMARY

- **Target System:** CAPYGO STORE (`https://capygo.id.vn/`)
- **Audit Scope:** Full read-only SAST, Secure Code Review, Threat Modeling, Business Logic & Payment Review, Dependency Audit (SCA), and Secret/Git History Scan on the authorized local repository (`accgiare-clone`).
- **Audit Date:** 2026-12-04
- **Safety Compliance:** Strictly read-only. Zero source code modified, zero database changes, zero production active scans, zero real transactions, all secrets redacted.

---

## 1. Executive Verdict

CAPYGO STORE already demonstrates **strong foundational engineering** compared to typical digital-goods storefronts:
- **Zero P0 (Critical) vulnerabilities confirmed** in source code.
- **Zero production dependency vulnerabilities** (`pnpm audit --prod` = 0).
- **100% of `/api/admin/**` routes** enforce both `middleware.ts` JWT verification and explicit `verifyAdminRequest()` defense-in-depth.
- **Zero `dangerouslySetInnerHTML` sinks** across `app/`, `components/`, and `lib/`.
- **Strong payment & inventory invariants:** Server-side pricing, SePay webhook auth + `transactionId` uniqueness, atomic serial claiming (FIFO + retry), magic-byte image upload validation, and no `.env` ever committed to Git history.

However, **3 High (P1)** and **6 Medium (P2)** findings were confirmed that require prioritized hardening before scaling volume or onboarding more staff/resellers.

---

## 2. Finding Distribution

| Severity | Confirmed / Config Weakness | Key Highlights |
|---|---:|---|
| **P0 — Critical** | **0** | None confirmed in audited source code |
| **P1 — High** | **3** | Non-revocable Admin/CTV JWTs + `.env` plaintext rewrite (`CAPY-001`); Unauthenticated & publicly cached KTV chat uploads (`CAPY-002`); Spoofable `X-Forwarded-For` rate limiting + weak default CTV PIN `888888` (`CAPY-003`) |
| **P2 — Medium** | **6** | SePay `accountNumber` mismatch only warns (`CAPY-004`); Order `accessToken` in URL `?token=` (`CAPY-005`); Unauthenticated order status metadata & `/verify` amplification (`CAPY-006`); Legacy fallback keys in `crypto.ts` & non-timing-safe worker secret (`CAPY-007`); Missing CSP/COOP/CORP headers (`CAPY-008`); Plaintext `Serial.content` & WireGuard keys in SQLite + destructive `prisma db push` in `npm run build` (`CAPY-009`) |
| **P3 — Low** | **3** | Unbounded `loginAttempts` map (`CAPY-010`); 6-char min admin password & no MFA (`CAPY-011`); No immutable Admin Audit Log (`CAPY-012`) |
| **P4 — Info** | **2** | 4 dev-only npm advisories (`CAPY-013`); VPS/Nginx/SSH/Backup host checks not testable from local source (`CAPY-014`) |

---

## 3. Internal Security Scorecard (Evidence-Based)

> *Internal rubric (not a formal certification). Unverified host/infra controls are scored conservatively and flagged with coverage.*

| Domain | Max | Score | Coverage | Key Notes |
|---|---:|---:|---:|---|
| Authentication | 10 | **6.5** | 100% | Scrypt + HS256 JWT good; lacks revocation on password/PIN change, MFA, and `.env` plaintext write issue |
| Authorization & Access Control | 15 | **12.5** | 100% | Admin & Reseller tenant isolation solid; KTV chat attachment route missing auth (`CAPY-002`) |
| API Security | 10 | **7.5** | 95% | Good validation; `X-Forwarded-For` rate-limit spoofing & `/verify` unauth trigger |
| Business Logic | 15 | **13.5** | 100% | Server-side pricing, coupon & FIFO atomic serial claiming verified strong |
| Payment & Delivery Security | 15 | **12.5** | 95% | SePay auth & idempotency strong; `accountNumber` mismatch warn-only & `?token=` in URL |
| Database & Data Protection | 10 | **6.5** | 95% | AES-256-GCM for provider API keys; `Serial.content` & VPN keys plaintext in SQLite |
| Infrastructure & Headers | 10 | **5.5** | 40% | Good Next.js headers (minus CSP); VPS/Nginx/UFW/SSH not directly inspected (**Not Tested**) |
| Dependency & Secret Mgmt | 5 | **4.0** | 100% | 0 prod CVEs, clean Git history; legacy fallback keys in `lib/crypto.ts` |
| Monitoring & Incident Response | 5 | **3.0** | 90% | Telegram alerts exist; no dedicated immutable Audit Log table |
| Backup & Recovery | 5 | **1.5** | 20% | No verified encrypted offsite backup / restore drill in repo (**Not Tested**) |
| **TOTAL** | **100** | **73.0 / 100** | **~84%** | **Conditional Pass — Fix P1 items first, then P2 hardening** |

---

## 4. Deliverables Index

- [SYSTEM_ARCHITECTURE.md](./SYSTEM_ARCHITECTURE.md) — Stack, Trust Boundaries, Attack Surface, Data Flow Diagram
- [THREAT_MODEL.md](./THREAT_MODEL.md) — STRIDE Threat Model & Role-Permission Matrix
- [VULNERABILITIES.md](./VULNERABILITIES.md) — Detailed 24-Field Vulnerability Catalog (`CAPY-001` to `CAPY-014`)
- [API_SECURITY_REPORT.md](./API_SECURITY_REPORT.md) — Full 77-Route API Security Inventory & Findings
- [PAYMENT_SECURITY_REPORT.md](./PAYMENT_SECURITY_REPORT.md) — VietQR, SePay Webhook, Business Logic & Delivery Audit
- [SECURITY_HARDENING_PLAN.md](./SECURITY_HARDENING_PLAN.md) — Phased Remediation Roadmap (A–D) & Patch Proposals
- [REGRESSION_TEST_PLAN.md](./REGRESSION_TEST_PLAN.md) — Security & Functional Regression Test Cases
- [INCIDENT_RESPONSE_PLAN.md](./INCIDENT_RESPONSE_PLAN.md) — IR Playbooks & Backup/Recovery Plan
