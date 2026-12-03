import { PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
  schemaEnsured: boolean | undefined
}

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma

let migrationPromise: Promise<void> | null = null

export async function ensureDatabaseSchema(): Promise<void> {
  if (globalForPrisma.schemaEnsured) return
  if (!migrationPromise) {
    migrationPromise = (async () => {
      try {
        const tableInfo = await prisma.$queryRawUnsafe<Array<{ name: string }>>(
          `PRAGMA table_info("Product");`
        )
        if (Array.isArray(tableInfo) && tableInfo.length > 0) {
          const cols = new Set(tableInfo.map((col) => col.name))
          if (!cols.has('isFeatured')) {
            console.log('[AutoMigration] Adding missing isFeatured column to Product table...')
            await prisma.$executeRawUnsafe(
              `ALTER TABLE "Product" ADD COLUMN "isFeatured" BOOLEAN NOT NULL DEFAULT 0;`
            )
          }
          if (!cols.has('fulfillmentType')) {
            await prisma.$executeRawUnsafe(
              `ALTER TABLE "Product" ADD COLUMN "fulfillmentType" TEXT NOT NULL DEFAULT 'serials';`
            )
          }
          if (!cols.has('quantityMode')) {
            await prisma.$executeRawUnsafe(
              `ALTER TABLE "Product" ADD COLUMN "quantityMode" TEXT NOT NULL DEFAULT 'flexible';`
            )
          }
          if (!cols.has('requiresInviteCode')) {
            await prisma.$executeRawUnsafe(
              `ALTER TABLE "Product" ADD COLUMN "requiresInviteCode" BOOLEAN NOT NULL DEFAULT 0;`
            )
          }
          // Clean up orphaned isFeatured flags on non-published or hidden/draft products
          try {
            await prisma.$executeRawUnsafe(
              `UPDATE "Product" SET "isFeatured" = 0 WHERE "isFeatured" = 1 AND ("editorialStatus" != 'published' OR "visibility" != 'public');`
            )
          } catch {}
        }

        // Check Variant table columns
        const variantTableInfo = await prisma.$queryRawUnsafe<Array<{ name: string }>>(
          `PRAGMA table_info("Variant");`
        )
        if (Array.isArray(variantTableInfo) && variantTableInfo.length > 0) {
          const cols = new Set(variantTableInfo.map((c) => c.name))
          if (!cols.has('tokenAmountB')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "Variant" ADD COLUMN "tokenAmountB" INTEGER;`)
          }
          if (!cols.has('isActive')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "Variant" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT 1;`)
          }
        }

        // Check SiteSettings table
        const settingsTableInfo = await prisma.$queryRawUnsafe<Array<{ name: string }>>(
          `PRAGMA table_info("SiteSettings");`
        )
        if (Array.isArray(settingsTableInfo) && settingsTableInfo.length > 0) {
          const cols = new Set(settingsTableInfo.map((c) => c.name))
          if (!cols.has('heroTitle')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "SiteSettings" ADD COLUMN "heroTitle" TEXT;`)
          }
          if (!cols.has('heroSubtitle')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "SiteSettings" ADD COLUMN "heroSubtitle" TEXT;`)
          }
          if (!cols.has('heroTitleColor')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "SiteSettings" ADD COLUMN "heroTitleColor" TEXT DEFAULT '#FAF4ED';`)
          }
          if (!cols.has('heroHighlightColor')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "SiteSettings" ADD COLUMN "heroHighlightColor" TEXT DEFAULT '#E6A66F';`)
          }
          if (!cols.has('heroCtaText')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "SiteSettings" ADD COLUMN "heroCtaText" TEXT DEFAULT 'Khám phá các gói';`)
          }
          if (!cols.has('ctvPin')) {
            try { await prisma.$executeRawUnsafe(`ALTER TABLE "SiteSettings" ADD COLUMN "ctvPin" TEXT DEFAULT '888888';`) } catch {}
          }
          if (!cols.has('ctvAccessEnabled')) {
            try { await prisma.$executeRawUnsafe(`ALTER TABLE "SiteSettings" ADD COLUMN "ctvAccessEnabled" BOOLEAN NOT NULL DEFAULT 1;`) } catch {}
          }
          if (!cols.has('priceListConfig')) {
            try { await prisma.$executeRawUnsafe(`ALTER TABLE "SiteSettings" ADD COLUMN "priceListConfig" TEXT;`) } catch {}
          }
        }

        // Check Order table columns & backfill
        const orderTableInfo = await prisma.$queryRawUnsafe<Array<{ name: string }>>(
          `PRAGMA table_info("Order");`
        )
        if (Array.isArray(orderTableInfo) && orderTableInfo.length > 0) {
          const cols = new Set(orderTableInfo.map((c) => c.name))
          if (!cols.has('subtotalCents')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "Order" ADD COLUMN "subtotalCents" INTEGER NOT NULL DEFAULT 0;`)
            // Backfill existing orders: subtotalCents = totalCents
            await prisma.$executeRawUnsafe(`UPDATE "Order" SET "subtotalCents" = "totalCents" WHERE "subtotalCents" = 0;`)
          }
          if (!cols.has('discountCents')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "Order" ADD COLUMN "discountCents" INTEGER NOT NULL DEFAULT 0;`)
          }
          if (!cols.has('couponId')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "Order" ADD COLUMN "couponId" TEXT;`)
          }
          if (!cols.has('couponCode')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "Order" ADD COLUMN "couponCode" TEXT;`)
          }
          if (!cols.has('couponSnapshot')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "Order" ADD COLUMN "couponSnapshot" TEXT;`)
          }
          if (!cols.has('idempotencyKey')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "Order" ADD COLUMN "idempotencyKey" TEXT;`)
          }
          if (!cols.has('inviteCode')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "Order" ADD COLUMN "inviteCode" TEXT;`)
          }
        }

        // Check OrderItem table columns
        const orderItemTableInfo = await prisma.$queryRawUnsafe<Array<{ name: string }>>(
          `PRAGMA table_info("OrderItem");`
        )
        if (Array.isArray(orderItemTableInfo) && orderItemTableInfo.length > 0) {
          const cols = new Set(orderItemTableInfo.map((c) => c.name))
          if (!cols.has('discountCents')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "OrderItem" ADD COLUMN "discountCents" INTEGER NOT NULL DEFAULT 0;`)
          }
          if (!cols.has('tokenAmountB')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "OrderItem" ADD COLUMN "tokenAmountB" INTEGER;`)
          }
          if (!cols.has('inviteCode')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "OrderItem" ADD COLUMN "inviteCode" TEXT;`)
          }
        }

        // Check BuffFulfillment table
        await prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS "BuffFulfillment" (
            "id" TEXT NOT NULL PRIMARY KEY,
            "orderItemId" TEXT NOT NULL UNIQUE,
            "orderId" TEXT NOT NULL,
            "inviteCode" TEXT NOT NULL,
            "tokenAmountB" INTEGER NOT NULL,
            "completedB" INTEGER,
            "status" TEXT NOT NULL DEFAULT 'pending',
            "usedMethod" TEXT,
            "providerOrderCode" TEXT,
            "partnerRef" TEXT,
            "lastCheckedAt" DATETIME,
            "errorMessage" TEXT,
            "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY ("orderItemId") REFERENCES "OrderItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
          );
        `)
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "BuffFulfillment_status_idx" ON "BuffFulfillment"("status");`)
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "BuffFulfillment_orderId_idx" ON "BuffFulfillment"("orderId");`)
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "BuffFulfillment_providerOrderCode_idx" ON "BuffFulfillment"("providerOrderCode");`)

        // Update Muse AI Buff products & variants quantity limit to max 5
        try {
          await prisma.$executeRawUnsafe(`
            UPDATE "Product" SET "quantityMode" = 'flexible' WHERE "fulfillmentType" = 'buff' OR "name" LIKE '%Buff Token%';
          `)
          await prisma.$executeRawUnsafe(`
            UPDATE "Variant" SET "maxQuantity" = 5 WHERE "tokenAmountB" IS NOT NULL OR "name" LIKE '%Buff Token%';
          `)
          // Consolidate Muse AI Buff 5B into Muse Buff product
          await prisma.$executeRawUnsafe(`
            UPDATE "Product" 
            SET "name" = 'MUSE AI - Buff Token Chính Chủ (1B - 5B - 10B - 20B - 30B)' 
            WHERE "slug" = 'muse-ai---buff-token-chinh-chu-10b-20b-30b' OR "name" LIKE 'MUSE AI - Buff Token Chính Chủ%';
          `)
          // Delete any standalone Muse 5B product variants & product
          await prisma.$executeRawUnsafe(`
            DELETE FROM "Variant" WHERE "productId" IN (
              SELECT "id" FROM "Product" WHERE "slug" = 'muse---buff-5-ty' OR "name" = 'MUSE - BUFF 5 TỶ' OR "name" = 'MUSE Buff 5 tỷ'
            );
          `)
          await prisma.$executeRawUnsafe(`
            DELETE FROM "Product" WHERE "slug" = 'muse---buff-5-ty' OR "name" = 'MUSE - BUFF 5 TỶ' OR "name" = 'MUSE Buff 5 tỷ';
          `)

          // Ensure Buff Token 5B variant exists in Muse Buff product
          const museProd = await prisma.product.findFirst({
            where: {
              OR: [
                { slug: 'muse-ai---buff-token-chinh-chu-10b-20b-30b' },
                { name: { contains: 'Buff Token' } },
              ],
            },
            include: { variants: true },
          })

          if (museProd) {
            const has5B = museProd.variants.some(
              (v) => v.tokenAmountB === 5 || v.name.includes('5B') || v.name.includes('5 Tỷ') || v.name.includes('5 TỶ')
            )

            if (!has5B) {
              const haivanConn = await prisma.providerConnection.findFirst({
                where: {
                  OR: [
                    { provider: 'haivan' },
                    { provider: 'shopbot' },
                    { name: { contains: 'Hải Vân' } },
                    { name: { contains: 'HaiVan' } },
                    { baseUrl: { contains: 'haivankhosi' } },
                  ],
                },
              })

              const s5 = await prisma.sourceProduct.findFirst({
                where: {
                  OR: [
                    { externalId: 'xyqzgjze' },
                    { sourceName: { contains: 'BUFF 5' } },
                    { sourceName: { contains: '5 TỶ' } },
                    { sourceName: { contains: '5 tỷ' } },
                  ],
                },
              })

              const v5 = await prisma.variant.create({
                data: {
                  productId: museProd.id,
                  name: 'Buff Token 5B (~5 Tỷ Tokens)',
                  tokenAmountB: 5,
                  provider: 'haivan',
                  providerPrice: s5?.sourcePrice ?? 7500,
                  priceCents: 11000,
                  compareAtPriceCents: 16000,
                  providerStock: s5?.sourceStock ?? 18,
                  minQuantity: 1,
                  maxQuantity: 5,
                  isActive: true,
                  sortOrder: 2,
                  connectionId: haivanConn?.id ?? s5?.connectionId ?? null,
                  sourceProductId: s5?.id ?? null,
                },
              })

              if (s5) {
                await prisma.sourceProduct.update({
                  where: { id: s5.id },
                  data: {
                    isAddedToStore: true,
                    variantId: v5.id,
                  },
                }).catch(() => {})
              }

              // Reorder sortOrders: 1B (1), 5B (2), 10B (3), 20B (4), 30B (5)
              const updatedVariants = await prisma.variant.findMany({
                where: { productId: museProd.id },
              })
              for (const v of updatedVariants) {
                let sOrder = 1
                if (v.tokenAmountB === 1 || v.name.includes('1B')) sOrder = 1
                else if (v.tokenAmountB === 5 || v.name.includes('5B')) sOrder = 2
                else if (v.tokenAmountB === 10 || v.name.includes('10B')) sOrder = 3
                else if (v.tokenAmountB === 20 || v.name.includes('20B')) sOrder = 4
                else if (v.tokenAmountB === 30 || v.name.includes('30B')) sOrder = 5

                await prisma.variant.update({
                  where: { id: v.id },
                  data: { sortOrder: sOrder, maxQuantity: 5 },
                }).catch(() => {})
              }
            }
          }
        } catch {}

        // Ensure StockImport table exists for daily stock import tracking
        try {
          await prisma.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "StockImport" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "importDate" TEXT NOT NULL,
              "itemInfo" TEXT NOT NULL,
              "quantity" INTEGER NOT NULL DEFAULT 1,
              "unitPrice" INTEGER NOT NULL,
              "totalCents" INTEGER NOT NULL,
              "note" TEXT,
              "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
          `)
          await prisma.$executeRawUnsafe(
            `CREATE INDEX IF NOT EXISTS "StockImport_importDate_idx" ON "StockImport"("importDate");`
          )
        } catch {}

        // Ensure CtvOrderNote table exists for independent CTV order & reconciliation ledger
        try {
          await prisma.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "CtvOrderNote" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "noteDate" TEXT NOT NULL,
              "customerName" TEXT NOT NULL,
              "content" TEXT NOT NULL,
              "amount" INTEGER NOT NULL,
              "note" TEXT,
              "status" TEXT NOT NULL DEFAULT 'pending',
              "settledAt" DATETIME,
              "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
          `)
          await prisma.$executeRawUnsafe(
            `CREATE INDEX IF NOT EXISTS "CtvOrderNote_noteDate_idx" ON "CtvOrderNote"("noteDate");`
          )
          await prisma.$executeRawUnsafe(
            `CREATE INDEX IF NOT EXISTS "CtvOrderNote_status_idx" ON "CtvOrderNote"("status");`
          )
        } catch {}

        // Ensure KtvChatMessage table exists for KTV <-> Admin web chat
        try {
          await prisma.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "KtvChatMessage" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "sender" TEXT NOT NULL,
              "senderLabel" TEXT,
              "message" TEXT,
              "imageUrl" TEXT,
              "isReadByAdmin" BOOLEAN NOT NULL DEFAULT 0,
              "isReadByKtv" BOOLEAN NOT NULL DEFAULT 0,
              "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
          `)
          await prisma.$executeRawUnsafe(
            `CREATE INDEX IF NOT EXISTS "KtvChatMessage_createdAt_idx" ON "KtvChatMessage"("createdAt");`
          )
        } catch {}

        // Ensure MuseRegJob & MuseWorkerStatus tables exist for self-hosted Muse registration worker
        try {
          await prisma.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "MuseRegJob" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "orderId" TEXT NOT NULL UNIQUE,
              "orderCode" TEXT NOT NULL,
              "email" TEXT NOT NULL,
              "packageKey" TEXT NOT NULL,
              "hasBuff30B" BOOLEAN NOT NULL DEFAULT 0,
              "status" TEXT NOT NULL DEFAULT 'queued',
              "step" TEXT NOT NULL DEFAULT 'queued',
              "otpCode" TEXT,
              "otpError" TEXT,
              "resendRequested" BOOLEAN NOT NULL DEFAULT 0,
              "errorMessage" TEXT,
              "workerLog" TEXT,
              "claimedAt" DATETIME,
              "completedAt" DATETIME,
              "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
          `)
          await prisma.$executeRawUnsafe(
            `CREATE INDEX IF NOT EXISTS "MuseRegJob_status_createdAt_idx" ON "MuseRegJob"("status", "createdAt");`
          )
          try {
            await prisma.$executeRawUnsafe(
              `ALTER TABLE "MuseRegJob" ADD COLUMN "jobType" TEXT NOT NULL DEFAULT 'register';`
            )
          } catch {}
          try {
            await prisma.$executeRawUnsafe(
              `ALTER TABLE "MuseRegJob" ADD COLUMN "inviteCode" TEXT;`
            )
          } catch {}
          try {
            await prisma.$executeRawUnsafe(
              `ALTER TABLE "MuseRegJob" ADD COLUMN "inviteUses" TEXT;`
            )
          } catch {}
          try {
            await prisma.$executeRawUnsafe(
              `ALTER TABLE "MuseRegJob" ADD COLUMN "accountState" TEXT;`
            )
          } catch {}
          await prisma.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "MuseWorkerStatus" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "workerName" TEXT,
              "vpnCountry" TEXT,
              "vpnIp" TEXT,
              "lastHeartbeatAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
          `)
          await prisma.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "MuseVpnConfig" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "name" TEXT NOT NULL,
              "configText" TEXT NOT NULL,
              "endpoint" TEXT,
              "isActive" BOOLEAN NOT NULL DEFAULT 1,
              "status" TEXT NOT NULL DEFAULT 'ready',
              "lastError" TEXT,
              "lastUsedAt" DATETIME,
              "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
          `)
        } catch {}

        globalForPrisma.schemaEnsured = true
      } catch (err) {
        console.error('[AutoMigration] Failed to verify/migrate schema:', err)
      } finally {
        migrationPromise = null
      }
    })()
  }
  return migrationPromise
}

// Auto-run check on server process startup
if (typeof window === 'undefined') {
  ensureDatabaseSchema().catch(() => {})
}

