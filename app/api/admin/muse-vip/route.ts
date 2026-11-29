import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { prisma, ensureDatabaseSchema } from '@/lib/db'
import { verifyAdminRequest } from '@/lib/auth'
import { decryptSecret } from '@/lib/crypto'
import {
  getAccgiareProducts,
  getAccgiareWallet,
  normalizeAccgiareBaseUrl,
} from '@/lib/accgiare-affiliate'
import {
  getMuseVipAdminConfig,
  MUSE_VIP_PACKAGE_DEFS,
  MuseVipPackageKey,
  saveMuseVipAdminConfig,
} from '@/lib/muse-vip-config'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const auth = await verifyAdminRequest(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: 'Unauthorized: Admin privileges required' }, { status: 401 })
  }

  try {
    await ensureDatabaseSchema()
    const config = await getMuseVipAdminConfig()
    return NextResponse.json({ success: true, config })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Lỗi đọc cấu hình Muse VIP'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

export async function PUT(req: Request) {
  const auth = await verifyAdminRequest(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: 'Unauthorized: Admin privileges required' }, { status: 401 })
  }

  try {
    await ensureDatabaseSchema()
    const body = await req.json()
    const productName = typeof body.productName === 'string' ? body.productName.trim() : ''
    const isEnabled = Boolean(body.isEnabled)
    const baseUrl = typeof body.baseUrl === 'string' ? body.baseUrl.trim() : undefined
    const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : undefined
    const rawPackages = Array.isArray(body.packages) ? body.packages : []

    if (!productName) {
      return NextResponse.json({ error: 'Vui lòng nhập tiêu đề trang Muse VIP' }, { status: 400 })
    }

    const normalizedPackages: Array<{
      key: MuseVipPackageKey
      name: string
      priceCents: number
      compareAtPriceCents: number | null
      wholesaleVnd: number
      maxQuantity: number | null
      isActive: boolean
    }> = []

    for (const def of MUSE_VIP_PACKAGE_DEFS) {
      const found = rawPackages.find((p: { key?: unknown }) => p?.key === def.key)
      if (!found) {
        return NextResponse.json({ error: `Thiếu cấu hình gói "${def.defaultName}"` }, { status: 400 })
      }

      const name = typeof found.name === 'string' ? found.name.trim() : ''
      if (!name) {
        return NextResponse.json({ error: `Tên gói không được để trống` }, { status: 400 })
      }

      const priceCents = Math.round(Number(found.priceCents))
      if (!Number.isFinite(priceCents) || priceCents < 1000 || priceCents > 100000000) {
        return NextResponse.json(
          { error: `Giá bán gói "${name}" phải từ 1.000đ đến 100.000.000đ` },
          { status: 400 }
        )
      }

      const wholesaleVnd = Number.isFinite(Number(found.wholesaleVnd))
        ? Math.max(0, Math.round(Number(found.wholesaleVnd)))
        : def.defaultWholesaleVnd

      const rawCompare =
        found.compareAtPriceCents === null ||
        found.compareAtPriceCents === undefined ||
        found.compareAtPriceCents === ''
          ? null
          : Math.round(Number(found.compareAtPriceCents))
      const compareAtPriceCents =
        rawCompare !== null && Number.isFinite(rawCompare) && rawCompare > priceCents
          ? rawCompare
          : null

      const maxQuantity =
        def.deliveryMode === 'service'
          ? 1
          : found.maxQuantity === null || found.maxQuantity === undefined || found.maxQuantity === ''
          ? def.defaultMaxQty
          : Math.max(1, Math.min(100, Math.floor(Number(found.maxQuantity))))

      normalizedPackages.push({
        key: def.key,
        name,
        priceCents,
        compareAtPriceCents,
        wholesaleVnd,
        maxQuantity,
        isActive: found.isActive !== false,
      })
    }

    if (!normalizedPackages.some((p) => p.isActive)) {
      return NextResponse.json(
        { error: 'Phải bật ít nhất 1 gói sản phẩm hoạt động' },
        { status: 400 }
      )
    }

    const updated = await saveMuseVipAdminConfig({
      productName,
      isEnabled,
      baseUrl,
      apiKey,
      packages: normalizedPackages,
    })

    try {
      revalidatePath('/muse-vip')
      revalidatePath('/admin/muse-vip')
    } catch {
      // ignore revalidate failures outside Next runtime
    }

    return NextResponse.json({
      success: true,
      message: 'Đã lưu cấu hình Muse VIP & đồng bộ giá bán riêng thành công.',
      config: updated,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Lỗi lưu cấu hình Muse VIP'
    return NextResponse.json({ error: msg }, { status: 400 })
  }
}

export async function POST(req: Request) {
  const auth = await verifyAdminRequest(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: 'Unauthorized: Admin privileges required' }, { status: 401 })
  }

  try {
    await ensureDatabaseSchema()
    const body = await req.json().catch(() => ({}))
    const rawKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : ''
    const baseUrl = normalizeAccgiareBaseUrl(
      typeof body.baseUrl === 'string' ? body.baseUrl : undefined
    )

    const existingConn = await prisma.providerConnection.findFirst({
      where: {
        OR: [{ provider: 'accgiare' }, { baseUrl: { contains: 'accgiare.id.vn' } }],
      },
      orderBy: { createdAt: 'asc' },
    })

    let effectiveKey = rawKey
    if (!effectiveKey && existingConn?.apiKeyEncrypted) {
      effectiveKey = decryptSecret(existingConn.apiKeyEncrypted)
    }

    if (!effectiveKey) {
      return NextResponse.json(
        { error: 'Vui lòng nhập API Key (ctv_...) trước khi test kết nối.' },
        { status: 400 }
      )
    }

    const [walletRes, productsRes] = await Promise.all([
      getAccgiareWallet({ baseUrl, apiKey: effectiveKey, timeoutMs: 8000 }),
      getAccgiareProducts({ baseUrl, apiKey: effectiveKey, timeoutMs: 10000 }),
    ])

    if (!walletRes.success || !walletRes.wallet) {
      if (existingConn) {
        await prisma.providerConnection.update({
          where: { id: existingConn.id },
          data: {
            lastSyncedAt: new Date(),
            lastSyncStatus: 'failed',
            lastSyncError: walletRes.error || 'Wallet check failed',
          },
        })
      }
      return NextResponse.json(
        { error: walletRes.error || 'Không thể xác thực API Key với AccGiaRe' },
        { status: 400 }
      )
    }

    if (existingConn && !rawKey) {
      await prisma.providerConnection.update({
        where: { id: existingConn.id },
        data: {
          balanceVnd: walletRes.wallet.availableBalanceVnd,
          lastSyncedAt: new Date(),
          lastSyncStatus: 'success',
          lastSyncError: null,
        },
      })
    }

    const syncedPackages = MUSE_VIP_PACKAGE_DEFS.map((def) => {
      const prod = productsRes.products?.find((p) => p.productId === def.externalProductId)
      const variant = prod?.variants?.find((v) => v.variantId === def.externalVariantId)
      return {
        key: def.key,
        externalVariantId: def.externalVariantId,
        found: Boolean(variant),
        affiliateEnabled: Boolean(prod?.affiliateEnabled),
        deliveryType: prod?.deliveryType || def.deliveryMode,
        sourceName: variant?.name || def.defaultName,
        wholesaleVnd:
          typeof variant?.wholesalePriceVnd === 'number'
            ? variant.wholesalePriceVnd
            : def.defaultWholesaleVnd,
        suggestedRetailVnd:
          typeof variant?.retailPriceVnd === 'number'
            ? variant.retailPriceVnd
            : def.defaultPriceCents,
        minQuantity: variant?.minQuantity ?? def.defaultMinQty,
        maxQuantity: variant?.maxQuantity ?? def.defaultMaxQty,
      }
    })

    return NextResponse.json({
      success: true,
      wallet: walletRes.wallet,
      totalCatalogProducts: productsRes.products?.length ?? 0,
      syncedPackages,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Lỗi test API AccGiaRe'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
