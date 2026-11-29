# Muse VIP Affiliate Implementation Plan

> **For agentic workers:** Implement modularly following the existing `ShopXoaiNon` + `BuffMuse` patterns cleanly without changing existing Prisma schema or polluting any public storefront route.

**Goal:** Add an isolated trial storefront (`/muse-vip`), dedicated admin tab (`/admin/muse-vip`), and `accgiare.id.vn` affiliate API integration with Admin-customizable prices.

## Tasks
1. **AccGiaRe Affiliate Client (`lib/accgiare-affiliate.ts`)**
   - `normalizeAccgiareBaseUrl`, SSRF-safe `AccgiareConfig`, `getAccgiareActiveConnection()`.
   - `getAccgiareWallet`, `getAccgiareProducts`, `createAccgiareOrder`, `getAccgiareOrderStatus`.
   - `verifyAccgiareVariantStock` helper checking `affiliateEnabled` & wholesale sync.
2. **Provider Registry Integration (`lib/providers/registry.ts`)**
   - Add `accgiareAdapter` (`id: "accgiare"`) implementing `validateHost`, `testConnection`, and `fetchCatalog`.
   - Update `resolveEffectiveProvider` to detect `accgiare.id.vn`.
3. **Isolated Muse VIP Config Service (`lib/muse-vip-config.ts`)**
   - Define `MUSE_VIP_PACKAGES` metadata for the 3 fixed external variants (`var-muse-1b-kbh`, `e0797f84-5efd-47e8-b470-6f350e070aee`, `8a6c10de-30ce-4160-8bac-5cbf58af5c30`).
   - `getMuseVipStorefrontConfig()` & `getMuseVipAdminConfig()` reading hidden product `muse-vip-affiliate-trial` + masked `ProviderConnection` info (never exposing encrypted or raw API key to client).
   - `saveMuseVipAdminConfig()` upserting `ProviderConnection(provider: "accgiare")`, `SourceProduct` entries, hidden `Product`, and 3 `Variant` rows with Admin custom prices, compareAtPrice, active flags, and quantity limits.
4. **Fulfillment & Order Status Integration (`lib/fulfillment.ts`, `lib/provider-stock-verifier.ts`, `components/storefront/OrderStatus.tsx`)**
   - Add `isAccgiare` branch in `lib/fulfillment.ts` (including `isSerialDelivery`) with idempotent `[ACCGIARE_ORDER:...]` check, `createAccgiareOrder`, `getAccgiareOrderStatus` polling, `Serial` persistence, and `AdminNotification`.
   - Update `OrderStatus.tsx` `processing` state to surface helpful service/OTP contact instructions + Zalo button if order note references Gmail/OTP or `[ACCGIARE_ORDER:`.
5. **API Routes (`/api/muse-vip/orders`, `/api/admin/muse-vip`)**
   - `POST /api/muse-vip/orders`: isolated rate-limited checkout validating `muse-vip-affiliate-trial` hidden product, active provider connection, email, min/max quantity, optional coupon? (or keep clean direct checkout), creating `Order` + `OrderItem` + `order_access_<id>` cookie.
   - `GET/PUT/POST /api/admin/muse-vip`: Admin-auth protected endpoints to read config, save custom prices & API key (preserving existing key if left blank), test connection (`GET /wallet` + `GET /products`), and sync wholesale prices from `accgiare.id.vn`.
6. **UI Pages (`/muse-vip` & `/admin/muse-vip` + Admin Sidebar Link)**
   - `app/muse-vip/page.tsx` + `components/storefront/MuseVipClient.tsx`: clean standalone storefront matching CAPYGO dark/warm theme with package selector, wholesale/feature badges, Gmail input, quantity stepper (locked to 1 on `service` packages), total calculation, and VietQR redirect. (Zero links from main Header/Footer/home/catalog.)
   - `app/admin/muse-vip/page.tsx` + `app/admin/muse-vip/MuseVipAdminClient.tsx`: dedicated Admin tab added under `NAV_GROUPS` in `app/admin/layout.tsx` allowing API key setup, live wallet/API test (`0đ`), wholesale sync, and custom price/status editing for all 3 packages + direct link to open `/muse-vip`.
7. **Verification**
   - Run `npx tsc --noEmit` and `npm run lint`.
   - Run live read-only API test against `https://accgiare.id.vn/api/v1/affiliate/wallet` & `/products` (`0đ`) and verify SSR/API behavior locally if possible.
