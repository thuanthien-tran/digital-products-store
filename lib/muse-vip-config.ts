import { prisma } from './db'
import { encryptSecret, maskApiKey } from './crypto'
import { ACCGIARE_DEFAULT_BASE_URL, normalizeAccgiareBaseUrl } from './accgiare-affiliate'

export const MUSE_VIP_PRODUCT_SLUG = 'muse-vip-affiliate-trial'

export type MuseVipPackageKey = 'muse-white' | 'muse-30b'

export interface MuseVipPackageDef {
  key: MuseVipPackageKey
  externalProductId: string
  externalVariantId: string
  deliveryMode: 'serials' | 'service'
  defaultName: string
  defaultWholesaleVnd: number
  defaultPriceCents: number
  defaultCompareAtPriceCents: number | null
  defaultMinQty: number
  defaultMaxQty: number | null
  requiresCustomerGmail: boolean
  badge: string
  description: string
  sortOrder: number
}

export const MUSE_VIP_PACKAGE_DEFS: readonly MuseVipPackageDef[] = [
  {
    key: 'muse-white',
    externalProductId: '3d69111b-0fd4-4db8-824d-667244e2958d',
    externalVariantId: 'e0797f84-5efd-47e8-b470-6f350e070aee',
    deliveryMode: 'service',
    defaultName: 'Tạo Tài Khoản Muse Trắng (Chính chủ)',
    defaultWholesaleVnd: 15000,
    defaultPriceCents: 20000,
    defaultCompareAtPriceCents: 30000,
    defaultMinQty: 1,
    defaultMaxQty: 1,
    requiresCustomerGmail: true,
    badge: 'Gmail chính chủ',
    description:
      'Tạo tài khoản Muse AI chính chủ trên Gmail của bạn (chưa kèm token buff). Hỗ trợ xác thực mã OTP 6 số gửi về Gmail.',
    sortOrder: 1,
  },
  {
    key: 'muse-30b',
    externalProductId: '3d69111b-0fd4-4db8-824d-667244e2958d',
    externalVariantId: '8a6c10de-30ce-4160-8bac-5cbf58af5c30',
    deliveryMode: 'service',
    defaultName: 'Tạo Tài Khoản Muse + Buff 30B (Chính chủ)',
    defaultWholesaleVnd: 60000,
    defaultPriceCents: 75000,
    defaultCompareAtPriceCents: 99000,
    defaultMinQty: 1,
    defaultMaxQty: 1,
    requiresCustomerGmail: true,
    badge: 'Chính chủ + 30B',
    description:
      'Tạo tài khoản Muse AI chính chủ trên Gmail của bạn kèm sẵn 30B Token (30 tỷ Token). Hỗ trợ xác thực mã OTP 6 số gửi về Gmail.',
    sortOrder: 2,
  },
] as const

export interface MuseVipPackageConfig {
  key: MuseVipPackageKey
  variantId: string | null
  externalProductId: string
  externalVariantId: string
  deliveryMode: 'serials' | 'service'
  name: string
  wholesaleVnd: number
  priceCents: number
  compareAtPriceCents: number | null
  minQuantity: number
  maxQuantity: number | null
  isActive: boolean
  requiresCustomerGmail: boolean
  badge: string
  description: string
}

export interface MuseVipConnectionSummary {
  id: string | null
  name: string
  baseUrl: string
  apiKeyMasked: string | null
  hasApiKey: boolean
  isEnabled: boolean
  balanceVnd: number
  lastSyncedAt: string | null
  lastSyncStatus: string | null
  lastSyncError: string | null
}

export interface MuseVipAdminConfig {
  existsInDb: boolean
  productId: string | null
  productName: string
  isEnabled: boolean
  packages: MuseVipPackageConfig[]
  connection: MuseVipConnectionSummary
}

export interface MuseVipStorefrontConfig {
  configured: boolean
  isEnabled: boolean
  productId: string | null
  productName: string
  packages: MuseVipPackageConfig[]
}

export function findPackageDefByExternalVariantId(extId?: string | null): MuseVipPackageDef | undefined {
  if (!extId) return undefined
  return MUSE_VIP_PACKAGE_DEFS.find((d) => d.externalVariantId === extId)
}

async function getMuseVipConnectionRecord() {
  return prisma.providerConnection.findFirst({
    where: {
      OR: [{ provider: 'accgiare' }, { baseUrl: { contains: 'accgiare.id.vn' } }],
    },
    orderBy: { createdAt: 'asc' },
  })
}

async function getMuseVipProductRecord() {
  return prisma.product.findUnique({
    where: { slug: MUSE_VIP_PRODUCT_SLUG },
    include: {
      variants: {
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        include: {
          sourceProduct: {
            select: { externalId: true, sourcePrice: true, sourceRegularPrice: true },
          },
        },
      },
    },
  })
}

function mapPackagesFromProduct(
  product: Awaited<ReturnType<typeof getMuseVipProductRecord>>
): MuseVipPackageConfig[] {
  const variants = product?.variants || []

  return MUSE_VIP_PACKAGE_DEFS.map((def) => {
    const matched = variants.find(
      (v) => v.sourceProduct?.externalId === def.externalVariantId
    )

    const wholesaleVnd = matched?.providerPrice ?? matched?.sourceProduct?.sourcePrice ?? def.defaultWholesaleVnd

    return {
      key: def.key,
      variantId: matched?.id || null,
      externalProductId: def.externalProductId,
      externalVariantId: def.externalVariantId,
      deliveryMode: def.deliveryMode,
      name: matched?.name || def.defaultName,
      wholesaleVnd,
      priceCents: matched?.priceCents ?? def.defaultPriceCents,
      compareAtPriceCents:
        matched !== undefined ? matched.compareAtPriceCents : def.defaultCompareAtPriceCents,
      minQuantity: matched?.minQuantity ?? def.defaultMinQty,
      maxQuantity:
        def.deliveryMode === 'service' ? 1 : matched?.maxQuantity ?? def.defaultMaxQty,
      isActive: matched ? matched.isActive : true,
      requiresCustomerGmail: def.requiresCustomerGmail,
      badge: def.badge,
      description: def.description,
    }
  })
}

async function ensureMuseVipProvisionedIfConnected() {
  const [product, conn] = await Promise.all([
    getMuseVipProductRecord(),
    getMuseVipConnectionRecord(),
  ])

  if (!product && conn && conn.isEnabled && conn.apiKeyEncrypted) {
    try {
      await saveMuseVipAdminConfig({
        productName: 'Tạo Tài Khoản Muse AI Chính Chủ',
        isEnabled: true,
        baseUrl: conn.baseUrl,
        packages: MUSE_VIP_PACKAGE_DEFS.map((def) => ({
          key: def.key,
          name: def.defaultName,
          priceCents: def.defaultPriceCents,
          compareAtPriceCents: def.defaultCompareAtPriceCents,
          wholesaleVnd: def.defaultWholesaleVnd,
          maxQuantity: def.defaultMaxQty,
          isActive: true,
        })),
      })
      const [refetchedProduct, refetchedConn] = await Promise.all([
        getMuseVipProductRecord(),
        getMuseVipConnectionRecord(),
      ])
      return { product: refetchedProduct, conn: refetchedConn }
    } catch (err) {
      console.error('[MuseVip auto-provision Error]:', err)
    }
  }

  return { product, conn }
}

export async function getMuseVipAdminConfig(): Promise<MuseVipAdminConfig> {
  const { product, conn } = await ensureMuseVipProvisionedIfConnected()

  const packages = mapPackagesFromProduct(product)
  const hasApiKey = Boolean(conn?.apiKeyEncrypted)
  const isEnabled = Boolean(
    product &&
      product.editorialStatus === 'published' &&
      product.statusOverride !== 'out_of_stock' &&
      conn?.isEnabled &&
      hasApiKey
  )

  return {
    existsInDb: Boolean(product),
    productId: product?.id || null,
    productName: product?.name || 'Tạo Tài Khoản Muse AI Chính Chủ',
    isEnabled,
    packages,
    connection: {
      id: conn?.id || null,
      name: conn?.name || 'AccGiaRe Affiliate API',
      baseUrl: conn?.baseUrl || ACCGIARE_DEFAULT_BASE_URL,
      apiKeyMasked: conn?.apiKeyMasked || null,
      hasApiKey,
      isEnabled: conn ? conn.isEnabled : true,
      balanceVnd: conn?.balanceVnd ?? 0,
      lastSyncedAt: conn?.lastSyncedAt ? conn.lastSyncedAt.toISOString() : null,
      lastSyncStatus: conn?.lastSyncStatus || null,
      lastSyncError: conn?.lastSyncError || null,
    },
  }
}

export async function getMuseVipStorefrontConfig(): Promise<MuseVipStorefrontConfig> {
  const { product, conn } = await ensureMuseVipProvisionedIfConnected()

  const allMapped = mapPackagesFromProduct(product).filter((p) => p.isActive)
  const purchasablePackages = allMapped.filter((p) => Boolean(p.variantId))
  const configured = Boolean(product && conn?.isEnabled && conn?.apiKeyEncrypted)
  const isEnabled = Boolean(
    configured &&
      product &&
      product.editorialStatus === 'published' &&
      product.statusOverride !== 'out_of_stock' &&
      purchasablePackages.length > 0
  )

  return {
    configured,
    isEnabled,
    productId: product?.id || null,
    productName: product?.name || 'Tạo Tài Khoản Muse AI Chính Chủ',
    packages: purchasablePackages.length > 0 ? purchasablePackages : allMapped,
  }
}

export interface SaveMuseVipPackageInput {
  key: MuseVipPackageKey
  name: string
  priceCents: number
  compareAtPriceCents: number | null
  wholesaleVnd?: number
  maxQuantity?: number | null
  isActive: boolean
}

export interface SaveMuseVipInput {
  productName: string
  isEnabled: boolean
  baseUrl?: string
  apiKey?: string
  packages: SaveMuseVipPackageInput[]
}

export async function saveMuseVipAdminConfig(input: SaveMuseVipInput): Promise<MuseVipAdminConfig> {
  const existingConn = await getMuseVipConnectionRecord()
  const rawKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : ''

  if (!rawKey && !existingConn?.apiKeyEncrypted) {
    throw new Error('Vui lòng nhập API Key AccGiaRe Affiliate (ctv_...) để kích hoạt kết nối.')
  }

  const cleanBaseUrl = normalizeAccgiareBaseUrl(input.baseUrl || existingConn?.baseUrl)
  const cleanProductName = input.productName.trim() || 'Muse AI VIP — Kênh Chính Chủ & Token'

  await prisma.$transaction(async (tx) => {
    // 1. Upsert ProviderConnection
    let connId = existingConn?.id || ''
    if (existingConn) {
      const connData: Record<string, unknown> = {
        provider: 'accgiare',
        baseUrl: cleanBaseUrl,
        // Keep the shared AccGiaRe API connection enabled whenever a key exists so /buff-muse
        // Auto-API still works even if /muse-vip (account creation) is toggled off.
        isEnabled: true,
      }
      if (rawKey) {
        connData.apiKeyEncrypted = encryptSecret(rawKey)
        connData.apiKeyMasked = maskApiKey(rawKey)
      }
      await tx.providerConnection.update({
        where: { id: existingConn.id },
        data: connData,
      })
      connId = existingConn.id
    } else {
      const createdConn = await tx.providerConnection.create({
        data: {
          name: 'AccGiaRe Affiliate API',
          provider: 'accgiare',
          baseUrl: cleanBaseUrl,
          apiKeyEncrypted: encryptSecret(rawKey),
          apiKeyMasked: maskApiKey(rawKey),
          isEnabled: true,
        },
      })
      connId = createdConn.id
    }

    // 2. Upsert hidden isolated Product (visibility MUST stay "hidden")
    const existingProduct = await tx.product.findUnique({
      where: { slug: MUSE_VIP_PRODUCT_SLUG },
      include: {
        variants: {
          include: { sourceProduct: { select: { externalId: true } } },
        },
      },
    })

    const productData = {
      name: cleanProductName,
      description:
        'Trang bán thử riêng các gói Tạo Tài Khoản Muse Chính Chủ (Muse Trắng & Muse + Buff 30B) kết nối trực tiếp AccGiaRe Affiliate API.',
      deliveryType: 'serials',
      fulfillmentType: 'serials',
      quantityMode: 'flexible',
      requiresInviteCode: false,
      visibility: 'hidden', // INVARIANT: Never show on public /, /san-pham, /bang-gia, or /api/v1/products
      editorialStatus: 'published',
      statusOverride: input.isEnabled ? 'auto' : 'out_of_stock',
      serviceInstructions:
        '• Gói Tạo Tài Khoản Muse Chính Chủ đăng ký trực tiếp bằng Gmail của bạn.\n• Sau khi thanh toán VietQR, hệ thống đã chuyển yêu cầu sang nguồn xử lý; nếu cần xác thực mã OTP 6 số gửi về Gmail, vui lòng giữ liên hệ hoặc nhắn Admin qua Zalo để hoàn tất trong vài phút.',
    }

    const productId = existingProduct
      ? (
          await tx.product.update({
            where: { id: existingProduct.id },
            data: productData,
          })
        ).id
      : (
          await tx.product.create({
            data: {
              ...productData,
              slug: MUSE_VIP_PRODUCT_SLUG,
              images: '[]',
              sortOrder: 999,
              isCustomized: true,
              customizedAt: new Date(),
            },
          })
        ).id

    // 3. Upsert SourceProduct & Variant for each of the 3 Muse VIP packages
    const existingVariants = existingProduct?.variants || []

    for (const def of MUSE_VIP_PACKAGE_DEFS) {
      const pkgInput = input.packages.find((p) => p.key === def.key)
      const priceCents = Math.max(1000, Math.round(pkgInput?.priceCents ?? def.defaultPriceCents))
      const wholesaleVnd = Math.max(
        0,
        Math.round(pkgInput?.wholesaleVnd ?? def.defaultWholesaleVnd)
      )
      const rawCompare = pkgInput?.compareAtPriceCents ?? null
      const compareAtPriceCents =
        rawCompare !== null && rawCompare > priceCents ? Math.round(rawCompare) : null
      const maxQty =
        def.deliveryMode === 'service'
          ? 1
          : pkgInput?.maxQuantity && pkgInput.maxQuantity >= 1
          ? Math.min(100, Math.floor(pkgInput.maxQuantity))
          : def.defaultMaxQty
      const variantName = pkgInput?.name?.trim() || def.defaultName
      const isActive = pkgInput ? Boolean(pkgInput.isActive) : true

      const sourceProd = await tx.sourceProduct.upsert({
        where: {
          connectionId_externalId: {
            connectionId: connId,
            externalId: def.externalVariantId,
          },
        },
        update: {
          provider: 'accgiare',
          sourceName: variantName,
          sourcePrice: wholesaleVnd,
          sourceRegularPrice: compareAtPriceCents,
          sourceStock: 99,
          maxQuantity: maxQty,
          sourceStatus: 'available',
          editorialStatus: 'ignored', // Keep out of Admin draft-queue clutter
          lastSyncedAt: new Date(),
        },
        create: {
          connectionId: connId,
          provider: 'accgiare',
          externalId: def.externalVariantId,
          sourceName: variantName,
          sourcePrice: wholesaleVnd,
          sourceRegularPrice: compareAtPriceCents,
          sourceStock: 99,
          maxQuantity: maxQty,
          sourceStatus: 'available',
          editorialStatus: 'ignored',
        },
      })

      const matchedVariant = existingVariants.find(
        (v) => v.sourceProduct?.externalId === def.externalVariantId
      )

      const variantData = {
        name: variantName,
        priceCents,
        compareAtPriceCents,
        minQuantity: def.defaultMinQty,
        maxQuantity: maxQty,
        sortOrder: def.sortOrder,
        isActive,
        provider: 'accgiare',
        providerPrice: wholesaleVnd,
        providerStock: 99,
        syncWithProvider: true,
        connectionId: connId,
        sourceProductId: sourceProd.id,
      }

      if (matchedVariant) {
        await tx.variant.update({
          where: { id: matchedVariant.id },
          data: variantData,
        })
      } else {
        await tx.variant.create({
          data: {
            ...variantData,
            productId,
          },
        })
      }
    }

    // Deactivate deprecated packages (e.g. var-muse-1b-kbh) if present from an earlier version
    const activeExtIds: string[] = MUSE_VIP_PACKAGE_DEFS.map((d) => d.externalVariantId)
    for (const v of existingVariants) {
      if (!v.sourceProduct?.externalId || !activeExtIds.includes(v.sourceProduct.externalId)) {
        await tx.variant.update({
          where: { id: v.id },
          data: { isActive: false },
        })
      }
    }
  })

  return getMuseVipAdminConfig()
}
