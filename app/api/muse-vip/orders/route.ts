import { NextResponse } from 'next/server'
import { prisma, ensureDatabaseSchema } from '@/lib/db'
import { generateOrderCode } from '@/lib/utils'
import { validateEmail, validateQuantity, generateAccessToken } from '@/lib/validations'
import { checkRateLimit, getClientIp } from '@/lib/rate-limit'
import {
  MUSE_VIP_PRODUCT_SLUG,
  MUSE_VIP_PACKAGE_DEFS,
  findPackageDefByExternalVariantId,
} from '@/lib/muse-vip-config'
import { ORDER_EXPIRY_MS } from '@/lib/order-expiry'
import { getMuseRegPolicy } from '@/lib/muse-reg-job'

export async function POST(req: Request) {
  try {
    await ensureDatabaseSchema()

    const ip = getClientIp(req)
    const rate = checkRateLimit(`muse_vip_order:${ip}`, 15, 60 * 1000)
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Bạn thao tác quá nhanh. Vui lòng thử lại sau 1 phút.' },
        { status: 429 }
      )
    }

    const body = await req.json()
    const variantId = typeof body.variantId === 'string' ? body.variantId.trim() : ''
    const packageKey = typeof body.packageKey === 'string' ? body.packageKey.trim() : ''
    const rawQty = Number(body.quantity ?? 1)
    const customerEmail = typeof body.email === 'string' ? body.email.trim() : ''
    const note = typeof body.note === 'string' ? body.note.trim() : ''
    const idempotencyKey =
      typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
        ? body.idempotencyKey.trim()
        : null

    if (body.consentAccepted === false) {
      return NextResponse.json(
        { error: 'Vui lòng đồng ý với chính sách thanh toán và bàn giao trước khi tạo đơn.' },
        { status: 400 }
      )
    }

    const policy = await getMuseRegPolicy()
    const emailCheck = validateEmail(customerEmail, {
      blockDisposable: policy.blockDisposableEmail,
      checkTypos: true,
    })
    if (!emailCheck.valid || !emailCheck.normalized) {
      return NextResponse.json(
        { error: emailCheck.error || 'Vui lòng nhập địa chỉ Email / Gmail hợp lệ.' },
        { status: 400 }
      )
    }

    // Check idempotent replay cleanly
    if (idempotencyKey) {
      const existingOrder = await prisma.order.findUnique({
        where: { idempotencyKey },
      })
      if (existingOrder) {
        const replayable =
          (existingOrder.status === 'pending' || existingOrder.status === 'partially_paid') &&
          Date.now() - new Date(existingOrder.createdAt).getTime() <= ORDER_EXPIRY_MS
        if (!replayable) {
          return NextResponse.json(
            { error: 'Phiên đặt hàng đã cũ, vui lòng thử lại.', code: 'IDEMPOTENCY_STALE' },
            { status: 409 }
          )
        }
        if (existingOrder.email === emailCheck.normalized) {
          const replayRes = NextResponse.json({
            id: existingOrder.id,
            code: existingOrder.code,
            accessToken: existingOrder.accessToken,
            totalCents: existingOrder.totalCents,
          })
          if (existingOrder.accessToken) {
            replayRes.cookies.set(`order_access_${existingOrder.id}`, existingOrder.accessToken, {
              httpOnly: true,
              secure: process.env.NODE_ENV === 'production',
              sameSite: 'lax',
              path: '/',
              maxAge: 30 * 24 * 60 * 60,
            })
          }
          return replayRes
        }
        return NextResponse.json(
          { error: 'Khóa giao dịch không khớp với email đơn hàng trước đó.' },
          { status: 400 }
        )
      }
    }

    if (!variantId && !packageKey) {
      return NextResponse.json({ error: 'Vui lòng chọn gói sản phẩm cần mua.' }, { status: 400 })
    }

    const qtyCheck = validateQuantity(rawQty)
    if (!qtyCheck.valid) {
      return NextResponse.json(
        { error: qtyCheck.error || 'Số lượng đặt mua không hợp lệ.' },
        { status: 400 }
      )
    }
    const quantity = Math.floor(rawQty)

    // Strict isolation: only allow variants belonging to the isolated Muse VIP product
    let variant = variantId
      ? await prisma.variant.findUnique({
          where: { id: variantId },
          include: {
            product: true,
            connection: true,
            sourceProduct: true,
          },
        })
      : null

    // Fallback: resolve or auto-provision Muse VIP product & variant by packageKey
    if (!variant && packageKey) {
      const def = MUSE_VIP_PACKAGE_DEFS.find((d) => d.key === packageKey)
      if (def) {
        let product = await prisma.product.findUnique({
          where: { slug: MUSE_VIP_PRODUCT_SLUG },
          include: {
            variants: {
              include: { product: true, connection: true, sourceProduct: true },
            },
          },
        })
        if (!product) {
          product = await prisma.product.create({
            data: {
              name: 'Muse AI VIP — Kênh Chính Chủ & Token',
              slug: MUSE_VIP_PRODUCT_SLUG,
              description: 'Tạo tài khoản Muse AI chính chủ trên Gmail của bạn.',
              deliveryType: 'service',
              editorialStatus: 'published',
              visibility: 'hidden',
            },
            include: {
              variants: {
                include: { product: true, connection: true, sourceProduct: true },
              },
            },
          })
        }

        variant =
          product.variants.find(
            (v) =>
              v.sourceProduct?.externalId === def.externalVariantId ||
              v.name === def.defaultName
          ) || null

        if (!variant) {
          variant = await prisma.variant.create({
            data: {
              productId: product.id,
              name: def.defaultName,
              priceCents: def.defaultPriceCents,
              compareAtPriceCents: def.defaultCompareAtPriceCents,
              providerPrice: def.defaultWholesaleVnd,
              minQuantity: def.defaultMinQty,
              maxQuantity: def.defaultMaxQty,
              isActive: true,
              sortOrder: def.sortOrder,
            },
            include: {
              product: true,
              connection: true,
              sourceProduct: true,
            },
          })
        }
      }
    }

    if (!variant || variant.product.slug !== MUSE_VIP_PRODUCT_SLUG) {
      return NextResponse.json(
        { error: 'Gói sản phẩm không thuộc danh mục Muse VIP hoặc không tồn tại.' },
        { status: 400 }
      )
    }

    if (
      !variant.isActive ||
      variant.product.editorialStatus !== 'published' ||
      variant.product.statusOverride === 'out_of_stock'
    ) {
      return NextResponse.json(
        { error: `Gói "${variant.name}" hiện đang tạm ngưng nhận đơn.` },
        { status: 400 }
      )
    }

    const extVariantId = variant.sourceProduct?.externalId || ''
    const pkgDef = findPackageDefByExternalVariantId(extVariantId)

    const effectiveMaxQty =
      pkgDef?.deliveryMode === 'service' ? 1 : variant.maxQuantity ?? pkgDef?.defaultMaxQty ?? 20
    const effectiveMinQty = variant.minQuantity || 1

    if (quantity < effectiveMinQty || quantity > effectiveMaxQty) {
      return NextResponse.json(
        {
          error:
            effectiveMaxQty === 1
              ? `Gói "${variant.name}" giới hạn đặt 1 tài khoản cho mỗi đơn.`
              : `Số lượng cho gói "${variant.name}" phải từ ${effectiveMinQty} đến ${effectiveMaxQty}.`,
        },
        { status: 400 }
      )
    }

    const liveWholesaleCost = variant.providerPrice ?? pkgDef?.defaultWholesaleVnd ?? null

    let code = generateOrderCode()
    let clash = await prisma.order.findUnique({ where: { code } })
    while (clash) {
      code = generateOrderCode()
      clash = await prisma.order.findUnique({ where: { code } })
    }

    const accessToken = generateAccessToken()
    const totalCents = variant.priceCents * quantity
    const isFreeOrder = totalCents === 0

    const noteParts = [`[MUSE_VIP]`, `[MUSE_SELF_REG]`, `[Nguồn: CapyGo Auto Worker]`]
    if (isFreeOrder) {
      noteParts.push(`[Miễn phí 0đ]`)
    }
    if (pkgDef?.requiresCustomerGmail) {
      noteParts.push(`Gmail nhận TK: ${emailCheck.normalized}`)
    }
    if (note) {
      noteParts.push(`Ghi chú khách: ${note}`)
    }

    const order = await prisma.order.create({
      data: {
        code,
        email: emailCheck.normalized,
        subtotalCents: totalCents,
        discountCents: 0,
        totalCents,
        status: isFreeOrder ? 'paid' : 'pending',
        accessToken,
        note: noteParts.join(' | '),
        idempotencyKey,
        items: {
          create: [
            {
              productId: variant.productId,
              variantId: variant.id,
              quantity,
              priceCents: variant.priceCents,
              productName: variant.product.name,
              variantName: variant.name,
              connectionId: variant.connectionId,
              connectionName: 'CapyGo Auto Worker (VPN Canada)',
              providerCost: liveWholesaleCost,
              discountCents: 0,
            },
          ],
        },
      },
    })

    if (isFreeOrder) {
      try {
        const {
          cancelActiveMuseRegJobsForEmail,
          ensureMuseRegJobForOrder,
        } = await import('@/lib/muse-reg-job')
        await cancelActiveMuseRegJobsForEmail(order.email)
        const isBuff30B =
          Boolean(variant.name?.includes('30B')) ||
          Boolean(extVariantId?.includes('30b')) ||
          packageKey === 'muse-30b'
        await ensureMuseRegJobForOrder({
          orderId: order.id,
          orderCode: order.code,
          email: order.email,
          packageKey: extVariantId || variant.id,
          hasBuff30B: isBuff30B,
        })
      } catch (jobErr) {
        console.error('[Free Muse VIP Order Queue Error]', jobErr)
      }
    }

    const res = NextResponse.json({
      id: order.id,
      code: order.code,
      accessToken,
      totalCents: order.totalCents,
    })

    res.cookies.set(`order_access_${order.id}`, accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 30 * 24 * 60 * 60,
    })

    return res
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Lỗi tạo đơn hàng Muse VIP'
    return NextResponse.json({ error: msg }, { status: 400 })
  }
}
