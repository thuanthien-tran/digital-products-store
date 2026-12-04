# CAPYGO STORE — SYSTEM ARCHITECTURE & ATTACK SURFACE

## 1. Verified Technology Stack

| Layer | Technology (Verified from Source) |
|---|---|
| **Frontend / Fullstack** | Next.js `16.4.6` (App Router, Turbopack), React `19.3.0`, TypeScript `5`, Tailwind CSS `4`, Radix UI |
| **Authentication** | Custom HS256 JWT (`jose@6.2.14`) via `HttpOnly` cookies (`admin_token`, `ctv_token`) + `scrypt` password hashing (`lib/password.ts`) |
| **Database & ORM** | SQLite (`file:/var/lib/capygo/store.db` on VPS) via Prisma `5.22.0` + raw-SQL tables (`MuseRegJob`, `MuseVpnConfig`, `MuseWorkerStatus`, `MuseRegPolicy`) |
| **Background Worker** | Node.js Playwright + WireProxy (`workers/muse-registrar/index.mjs`) managed by PM2 on VPS |
| **Payments** | VietQR + SePay Webhook (`/api/webhooks/sepay`) + Proactive Reconciliation (`lib/payment-reconcile.ts`, SePay / Timo Email) |
| **External Integrations** | AccGiaRe Affiliate API, ShopTool API, FatCat API, Dino API, HaiVan API, ShopXoaiNon API, Telegram Bot Webhook |
| **File Storage** | Local filesystem (`public/uploads/{products,branding,chat,sounds}`) served via `/api/uploads/**` |
| **VPS Runtime (Observed)** | Ubuntu 24.04.5 LTS, `systemd` (`capygo-web`), PM2 (`muse-worker`) |
| **Not Applicable (N/A)** | Redis, Docker containers, external Object Storage (S3/R2), Customer User Accounts/Wallets |

---

## 2. Data Flow Diagram & Trust Boundaries

```mermaid
flowchart LR
  subgraph Internet["Untrusted Zone (Internet)"]
    Guest["Guest / Buyer"]
    CTV["CTV / KTV (PIN)"]
    Admin["Admin (JWT)"]
    Reseller["Reseller Partner (API Key)"]
    SePay["SePay Payment Webhook"]
    TG["Telegram Bot Webhook"]
  end

  subgraph App["Trust Boundary 1: Next.js Server (capygo-web)"]
    MW["middleware.ts\n(/admin & /api/admin JWT)"]
    API["77 API Route Handlers"]
    BL["Business Logic\n(fulfillment, pricing, coupon, auth)"]
    FS["Local Uploads\n(public/uploads/*)"]
  end

  subgraph Data["Trust Boundary 2: Local Data & Worker"]
    DB[("SQLite DB\nstore.db")]
    Worker["PM2 Muse Worker\n(Playwright + WireProxy CA)"]
  end

  subgraph External["Trust Boundary 3: 3rd-Party APIs"]
    Providers["AccGiaRe / ShopTool / FatCat / Dino / HaiVan / XoaiNon"]
    Muse["Muse.ai / Meta"]
  end

  Guest --> API
  CTV --> API
  Admin --> MW --> API
  Reseller --> API
  SePay --> API
  TG --> API

  API --> BL
  BL --> DB
  API --> FS
  BL --> Providers
  Worker <-->|"x-worker-secret"| API
  Worker -->|"WireProxy VPN"| Muse
```

---

## 3. Attack Surface Inventory

| Surface | Count / Scope | Auth Mechanism | Risk Level |
|---|---:|---|---|
| Public Storefront Pages (`/`, `/product/[slug]`, `/muse-vip`, `/buff-muse`, `/lookup`, `/order/[id]`) | 10+ routes | Public / Order `accessToken` | High (Pricing, Delivery, IDOR) |
| Admin Dashboard & APIs (`/admin/**`, `/api/admin/**`) | 44 API routes | `admin_token` JWT (Cookie/Bearer) | Critical |
| CTV / KTV Portal & APIs (`/ctv`, `/ktv`, `/api/ctv/**`) | 6 API routes | `ctv_token` JWT via PIN | High |
| Partner Reseller API (`/api/v1/**`) | 3 API routes | `x-api-key` (`RESELLER_ACCOUNTS` / `RESELLER_API_KEY`) | High |
| Webhooks (`/api/webhooks/sepay`, `/api/telegram/webhook`) | 2 API routes | Secret header (`SEPAY_WEBHOOK_KEY`, `TELEGRAM_WEBHOOK_SECRET`) | Critical |
| Worker Internal API (`/api/worker/muse/**`) | 4 API routes | `x-worker-secret` | High |
| Cron Endpoint (`/api/cron/sync`) | 1 API route | `CRON_SECRET` / Admin Bearer | Medium |
| File Serving (`/api/uploads/**`) | 5 API routes | Public (No auth — **Issue on `/uploads/chat`**) | High |

---

## 4. Sensitive Assets Inventory

1. **Financial Assets:** SePay webhook processing, order totals, coupon discounts, AccGiaRe/ShopTool CTV wallet balances.
2. **Digital Inventory:** `Serial.content` (ready-made accounts/keys, e.g., 100 Muse AI 1B Token accounts).
3. **Credentials & Secrets:** `Admin.passwordHash`, `ProviderConnection.apiKeyEncrypted`, `MuseVpnConfig` (WireGuard private keys), `JWT_SECRET`, `ENCRYPTION_SECRET`, `SEPAY_WEBHOOK_KEY`, `MUSE_WORKER_SECRET`, `TELEGRAM_WEBHOOK_SECRET`.
4. **Customer & Operational Data:** Customer emails, Muse invite codes, OTP codes (transient in `MuseRegJob`), KTV-Admin chat logs & screenshots.
