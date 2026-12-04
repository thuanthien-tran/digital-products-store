import { NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { generateOrderCode } from "@/lib/utils"
import { validateEmail, validateQuantity, generateAccessToken } from "@/lib/validations"
import { verifyAdminRequest } from "@/lib/auth"
import { verifyVariantLiveStock } from "@/lib/provider-stock-verifier"
import { normalizeCouponCode, validateAndReserveCoupon, OrderItemEvalInput } from "@/lib/coupon-service"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"
import { ORDER_EXPIRY_MS } from "@/lib/order-expiry"
import {
  normalizeInviteCode,
  isValidInviteCode,
  calculateExpectedBuffCost,
  computeCustomBuffPrice,
} from "@/lib/buff-pricing"

interface OrderItemInput {
  productId: string
  variantId: string
  quantity: number
}

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req)
    const rate = checkRateLimit(`order_create:${ip}`, 20, 60 * 1000)
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Bạn đang tạo đơn quá nhanh. Vui lòng thử lại sau giây lát." },
        { status: 429 }
      )
    }

    const body = await req.json()
    const { email, items, consentAccepted } = body

    if (consentAccepted === false) {
      return NextResponse.json(
        { error: "Vui lòng đồng ý với Điều khoản dịch vụ và Chính sách bảo mật trước khi tiếp tục" },
        { status: 400 }
      )
    }

    const rawEmailProvided = typeof email === "string" && email.trim().length > 0
    const normalizedInviteHint = normalizeInviteCode(body.inviteCode || body.note)
    const fallbackBuffEmail = `buff_${(normalizedInviteHint || "guest").toLowerCase().replace(/[^a-z0-9]/g, "")}@capygo.local`

    const emailValidation = rawEmailProvided
      ? validateEmail(email)
      : body.buffMode === "manual" || normalizedInviteHint
      ? { valid: true, normalized: fallbackBuffEmail }
      : validateEmail(email)

    if (!emailValidation.valid) {
      return NextResponse.json(
        { error: emailValidation.error || "Địa chỉ email không hợp lệ" },
        { status: 400 }
      )
    }

    // Check Idempotency Key (Safe retry protection)
    const idempotencyKey = body.idempotencyKey && typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : null
    if (idempotencyKey) {
      const existingOrder = await prisma.order.findUnique({
        where: { idempotencyKey },
      })
      if (existingOrder) {
        // Only replay orders that are still payable. A stale key (expired/cancelled/paid order)
        // must never send the customer back to an old order — ask the client to rotate its key.
        const replayable =
          (existingOrder.status === "pending" || existingOrder.status === "partially_paid") &&
          Date.now() - new Date(existingOrder.createdAt).getTime() <= ORDER_EXPIRY_MS
        if (!replayable) {
          return NextResponse.json(
            { error: "Phiên đặt hàng đã cũ, vui lòng thử lại.", code: "IDEMPOTENCY_STALE" },
            { status: 409 }
          )
        }
        if (existingOrder.email === emailValidation.normalized) {
          const replayRes = NextResponse.json({
            id: existingOrder.id,
            code: existingOrder.code,
            accessToken: existingOrder.accessToken,
            idempotentReplay: true,
          })
          if (existingOrder.accessToken) {
            replayRes.cookies.set(`order_access_${existingOrder.id}`, existingOrder.accessToken, {
              httpOnly: true,
              secure: process.env.NODE_ENV === "production",
              sameSite: "lax",
              path: "/",
              maxAge: 30 * 24 * 60 * 60,
            })
          }
          return replayRes
        } else {
          return NextResponse.json({ error: "Khóa giao dịch không hợp lệ cho tài khoản này" }, { status: 400 })
        }
      }
    }

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { error: "Danh sách sản phẩm không hợp lệ" },
        { status: 400 }
      )
    }

    // Validate quantities
    for (const item of items as OrderItemInput[]) {
      const qtyValidation = validateQuantity(item.quantity)
      if (!qtyValidation.valid) {
        return NextResponse.json(
          { error: qtyValidation.error || "Số lượng sản phẩm không hợp lệ" },
          { status: 400 }
        )
      }
    }

    // Fetch variants with stock count, product visibility and connection snapshot info
    const variantIds = items.map((i: OrderItemInput) => i.variantId)
    const variants = await prisma.variant.findMany({
      where: { id: { in: variantIds } },
      include: {
        product: true,
        connection: true,
        sourceProduct: true,
        _count: { select: { serials: { where: { status: "available" } } } },
      },
    })

    // Buff Token Muse AI & Fixed Package validation
    const hasBuff = variants.some(
      (v) =>
        v.product.fulfillmentType === "buff" ||
        (v.product.fulfillmentType !== "serials" && v.tokenAmountB != null)
    )
    if (!hasBuff && !rawEmailProvided) {
      return NextResponse.json(
        { error: "Vui lòng nhập địa chỉ email của bạn" },
        { status: 400 }
      )
    }
    let validatedInviteCode: string | null = null

    if (hasBuff) {
      if (items.length > 1) {
        return NextResponse.json(
          { error: "Dịch vụ Buff Token Muse AI phải được đặt đơn riêng biệt, không thể mua chung với sản phẩm khác." },
          { status: 400 }
        )
      }
      const singleItem = items[0]
      if (singleItem.quantity < 1 || singleItem.quantity > 5) {
        return NextResponse.json(
          { error: "Dịch vụ Buff Token Muse AI hỗ trợ đặt từ 1 đến tối đa 5 lượt nạp / đơn." },
          { status: 400 }
        )
      }
      const rawCode = body.inviteCode || body.note
      validatedInviteCode = normalizeInviteCode(rawCode)
      if (!validatedInviteCode || !isValidInviteCode(validatedInviteCode)) {
        return NextResponse.json(
          { error: "Vui lòng nhập chính xác Mã Mời (Invite Code) hợp lệ (từ 4 đến 20 ký tự chữ và số, ví dụ: 0FBALX)." },
          { status: 400 }
        )
      }

      // Enforce per-inviteCode rate limit & max 30B per Docker buff batch
      const inviteRate = checkRateLimit(`buff_invite:${validatedInviteCode}`, 4, 10 * 60 * 1000)
      if (!inviteRate.allowed) {
        return NextResponse.json(
          { error: "Mã mời này đang có quá nhiều yêu cầu tạo đơn liên tiếp. Vui lòng thanh toán đơn cũ hoặc thử lại sau vài phút." },
          { status: 429 }
        )
      }

      const activePendingBuffCount = await prisma.order.count({
        where: {
          inviteCode: validatedInviteCode,
          status: "pending",
          createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
        },
      })
      if (activePendingBuffCount >= 2) {
        return NextResponse.json(
          { error: "Mã mời này đang có 2 đơn chờ thanh toán chưa hoàn tất. Vui lòng thanh toán đơn hiện có hoặc đợi hết hạn trước khi tạo thêm." },
          { status: 429 }
        )
      }

      const requestedBForCheck =
        body.customTokenAmountB != null
          ? Math.floor(Number(body.customTokenAmountB))
          : null
      const selectedVariant = variants.find((v) => v.id === singleItem.variantId)
      const perUnitB = requestedBForCheck ?? selectedVariant?.tokenAmountB ?? (() => {
        const m = (selectedVariant?.name || "").match(/(\d+)\s*b\b/i)
        return m ? parseInt(m[1], 10) : 1
      })()
      if (perUnitB * singleItem.quantity > 31) {
        return NextResponse.json(
          { error: "Mỗi lượt Buff hỗ trợ tối đa 31B Token / đơn. Vui lòng giảm số lượng." },
          { status: 400 }
        )
      }
    } else {
      const isFixed = variants[0]?.product.quantityMode === "fixed_package"
      if (isFixed && items[0]?.quantity !== 1) {
        return NextResponse.json(
          { error: "Dịch vụ này được cấu hình gói cố định 1 lượt nạp / đơn." },
          { status: 400 }
        )
      }
      if (body.inviteCode) {
        validatedInviteCode = normalizeInviteCode(body.inviteCode)
      }
    }

    // Consolidate quantities if the same variantId is submitted multiple times
    const variantQtyMap = new Map<string, number>()
    for (const item of items as OrderItemInput[]) {
      const current = variantQtyMap.get(item.variantId) || 0
      variantQtyMap.set(item.variantId, current + item.quantity)
    }

    // Check visibility, purchase limits, and live provider stock on consolidated quantities
    for (const [vId, totalQty] of variantQtyMap.entries()) {
      const variant = variants.find((v) => v.id === vId)
      if (!variant) {
        return NextResponse.json(
          { error: "Gói sản phẩm được chọn không tồn tại" },
          { status: 400 }
        )
      }

      // Check min/max purchase limits
      if (variant.minQuantity && totalQty < variant.minQuantity) {
        return NextResponse.json(
          { error: `Số lượng đặt mua tối thiểu cho "${variant.name}" là ${variant.minQuantity}` },
          { status: 400 }
        )
      }
      const isBuffVariant =
        variant.product.fulfillmentType === "buff" ||
        (variant.product.fulfillmentType !== "serials" &&
          (variant.tokenAmountB != null ||
            /buff/i.test(`${variant.product.name} ${variant.name}`)))

      const effectiveMaxQty = isBuffVariant ? Math.max(variant.maxQuantity || 5, 5) : variant.maxQuantity
      if (effectiveMaxQty && totalQty > effectiveMaxQty) {
        return NextResponse.json(
          { error: `Số lượng đặt mua tối đa cho mỗi đơn hàng của "${variant.name}" là ${effectiveMaxQty}` },
          { status: 400 }
        )
      }

      // INVARIANT: Hidden or unpublished products must not be orderable
      if (variant.product.visibility !== "public" || variant.product.editorialStatus !== "published") {
        return NextResponse.json(
          { error: `Sản phẩm "${variant.product.name}" hiện không khả dụng` },
          { status: 400 }
        )
      }

      // INVARIANT: Admin suspended products must not be orderable
      if (variant.product.statusOverride === "out_of_stock") {
        return NextResponse.json(
          { error: `Sản phẩm "${variant.product.name}" hiện đang tạm khóa bán bởi quản trị viên` },
          { status: 400 }
        )
      }

      const isProviderBacked =
        !isBuffVariant &&
        Boolean(
          variant.connectionId ||
          variant.provider ||
          variant.product.deliveryType === "fatcat" ||
          variant.product.deliveryType === "dino"
        )

      if (isProviderBacked) {
        // Safe fulfillment guard: When FatCat live buy is not activated, reject checkout if no local stock
        const isLiveBuyActive = process.env.ENABLE_FATCAT_LIVE_BUY === "true"
        if (
          (variant.provider === "fatcat" || variant.product.deliveryType === "fatcat") &&
          !isLiveBuyActive &&
          variant._count.serials < totalQty
        ) {
          return NextResponse.json(
            {
              error: `Sản phẩm "${variant.product.name}" chưa bật kênh thanh toán trực tuyến. Vui lòng liên hệ hỗ trợ.`,
            },
            { status: 400 }
          )
        }

        // Live on-demand pre-checkout verification with provider adapter
        const verifyRes = await verifyVariantLiveStock(vId)

        if (!verifyRes.ok) {
          const cachedStock = Math.max(
            variant.providerStock ?? 0,
            variant.sourceProduct?.sourceStock ?? 0
          ) + variant._count.serials

          const isStoreActive =
            (cachedStock >= totalQty && variant.sourceProduct?.sourceStatus === "available") ||
            variant.product.statusOverride === "in_stock"

          if (!isStoreActive) {
            if (verifyRes.isNetworkOrTimeout) {
              return NextResponse.json(
                {
                  error: "Chưa thể kết nối tới kho đại lý lúc này. Vui lòng thử lại sau giây lát.",
                  code: "UNVERIFIED_SOURCE",
                },
                { status: 503 }
              )
            }
            return NextResponse.json(
              {
                error: verifyRes.error || "Không thể xác minh nguồn hàng từ đại lý",
                code: "UNVERIFIED_SOURCE",
              },
              { status: 400 }
            )
          }
          console.warn(`[Checkout] Phục vụ đơn từ cấu hình DB (Tồn: ${cachedStock}) do đại lý tạm thời chưa phản hồi.`)
        } else if (verifyRes.stock < totalQty) {
          if (verifyRes.stock === 0) {
            return NextResponse.json(
              {
                error: "Gói này vừa hết hàng. Vui lòng chọn gói khác hoặc quay lại sau.",
                code: "OUT_OF_STOCK",
              },
              { status: 400 }
            )
          }
          return NextResponse.json(
            {
              error: `Kho đại lý hiện chỉ còn ${verifyRes.stock} suất (bạn đang yêu cầu tổng cộng ${totalQty}). Vui lòng giảm số lượng.`,
              code: "INSUFFICIENT_STOCK",
              availableStock: verifyRes.stock,
            },
            { status: 400 }
          )
        }
      } else if (variant.product.deliveryType === "serials" && variant.product.fulfillmentType !== "buff" && variant._count.serials < totalQty) {
        return NextResponse.json(
          {
            error: `Sản phẩm "${variant.product.name} - ${variant.name}" chỉ còn ${variant._count.serials} trong kho (bạn đang yêu cầu tổng cộng ${totalQty})`,
            code: "OUT_OF_STOCK",
          },
          { status: 400 }
        )
      }
    }

    let totalCents = 0
    interface ItemToCreate {
      productId: string
      variantId: string
      quantity: number
      priceCents: number
      productName: string
      variantName: string
      connectionId: string | null
      connectionName: string | null
      providerCost: number | null
      tokenAmountB: number | null
      inviteCode: string | null
      discountCents?: number
    }
    const itemsToCreate: ItemToCreate[] = []

    const accgiareConn = hasBuff
      ? await (await import("@/lib/accgiare-affiliate")).getAccgiareActiveConnection()
      : null
    const explicitManualBuff = hasBuff && (
      body.buffMode === "manual" ||
      variants.some((v) => v.provider === "manual")
    )
    const isAccgiareBuffMode = Boolean(
      hasBuff && !explicitManualBuff && accgiareConn?.config
    )
    const hasShopToolBuff = Boolean(
      hasBuff &&
      !explicitManualBuff &&
      !isAccgiareBuffMode &&
      variants.some((v) => v.provider === "shoptool" || v.provider === "shoptoolgiare")
    )
    const isManualBuffMode = Boolean(
      hasBuff && (explicitManualBuff || (!hasShopToolBuff && !isAccgiareBuffMode))
    )
    const requestedCustomB =
      hasBuff && body.customTokenAmountB != null
        ? Math.floor(Number(body.customTokenAmountB))
        : null

    if (requestedCustomB !== null && (!Number.isFinite(requestedCustomB) || requestedCustomB < 1 || requestedCustomB > 31)) {
      return NextResponse.json(
        { error: "Số lượng token buff tùy chọn phải từ 1B đến tối đa 31B." },
        { status: 400 }
      )
    }

    for (const item of items as OrderItemInput[]) {
      const variant = variants.find((v) => v.id === item.variantId)!

      if (item.productId && variant.productId !== item.productId) {
        return NextResponse.json(
          { error: "Thông tin sản phẩm và biến thể không đồng bộ" },
          { status: 400 }
        )
      }

      const isBuffVariant =
        variant.product.fulfillmentType === "buff" ||
        (variant.product.fulfillmentType !== "serials" &&
          (variant.tokenAmountB != null ||
            /buff/i.test(`${variant.product.name} ${variant.name}`)))

      let unitPriceCents = variant.priceCents
      let resolvedVariantId = variant.id
      let resolvedVariantName = variant.name
      let resolvedConnId = isManualBuffMode
        ? null
        : isAccgiareBuffMode
        ? accgiareConn?.connectionId || variant.connectionId || null
        : variant.connectionId || null
      let resolvedConnName = isManualBuffMode
        ? "Admin Tự Buff"
        : isAccgiareBuffMode
        ? accgiareConn?.connectionName || "AccGiaRe Auto-Buff"
        : variant.connection?.name || null

      let tokenAmountB: number | null = isBuffVariant ? variant.tokenAmountB : null
      if (isBuffVariant && tokenAmountB == null && variant.name) {
        const bMatch = variant.name.match(/(\d+)\s*b\b/i)
        if (bMatch) {
          tokenAmountB = parseInt(bMatch[1], 10)
        }
      }
      if (tokenAmountB == null && isBuffVariant) {
        tokenAmountB = 1
      }

      if (isBuffVariant && requestedCustomB !== null) {
        const activeProductVariants = await prisma.variant.findMany({
          where: { productId: variant.productId, isActive: true },
          select: { id: true, name: true, priceCents: true, tokenAmountB: true },
        })
        const customCalc = computeCustomBuffPrice(requestedCustomB, activeProductVariants)
        unitPriceCents = customCalc.priceCents
        tokenAmountB = requestedCustomB
        if (customCalc.matchedVariant) {
          resolvedVariantId = customCalc.matchedVariant.id
          resolvedVariantName = customCalc.isCustomAmount
            ? `Buff ${requestedCustomB}B Token Muse AI (Tùy chọn)`
            : customCalc.matchedVariant.name
        } else {
          resolvedVariantName = `Buff ${requestedCustomB}B Token Muse AI`
        }
        if (isManualBuffMode) {
          resolvedConnId = null
          resolvedConnName = "Admin Tự Buff"
        } else if (isAccgiareBuffMode) {
          resolvedConnId = accgiareConn?.connectionId || variant.connectionId || null
          resolvedConnName = accgiareConn?.connectionName || "AccGiaRe Auto-Buff"
        }
      }

      const itemTotal = unitPriceCents * item.quantity
      totalCents += itemTotal

      const wholesaleCost = isAccgiareBuffMode && tokenAmountB
        ? tokenAmountB * 1250
        : requestedCustomB !== null && tokenAmountB
        ? calculateExpectedBuffCost(tokenAmountB)
        : variant.providerPrice || (tokenAmountB ? calculateExpectedBuffCost(tokenAmountB) : null)

      itemsToCreate.push({
        productId: variant.productId,
        variantId: resolvedVariantId,
        quantity: item.quantity,
        priceCents: unitPriceCents,
        productName: variant.product.name,
        variantName: resolvedVariantName,
        connectionId: resolvedConnId,
        connectionName: resolvedConnName,
        providerCost: wholesaleCost,
        tokenAmountB,
        inviteCode: isBuffVariant ? validatedInviteCode : null,
      })
    }

    // Unique order code
    let code = generateOrderCode()
    let existing = await prisma.order.findUnique({ where: { code } })
    while (existing) {
      code = generateOrderCode()
      existing = await prisma.order.findUnique({ where: { code } })
    }

    const accessToken = generateAccessToken()

    // Build informative order note including invite code and handling providers
    const providerSummaries = itemsToCreate
      .map((it) => {
        const provName = it.connectionName || "Hệ thống"
        return `${it.variantName || "Sản phẩm"} -> ${provName}`
      })
      .join("; ")

    const noteParts: string[] = []
    if (isManualBuffMode) {
      noteParts.push(`[BUFF_ADMIN_NOTIFY]`)
    } else if (isAccgiareBuffMode) {
      noteParts.push(`[AUTO_BUFF_ACCGIARE]`)
    }
    if (validatedInviteCode) {
      noteParts.push(`Mã mời Muse: ${validatedInviteCode}`)
    }
    if (providerSummaries) {
      noteParts.push(`[Đại lý: ${providerSummaries}]`)
    }
    if (body.note && typeof body.note === "string" && body.note.trim()) {
      noteParts.push(`Ghi chú khách: ${body.note.trim()}`)
    }
    const orderNote = noteParts.join(" | ") || null

    const rawCouponCode = body.couponCode && typeof body.couponCode === "string" ? normalizeCouponCode(body.couponCode) : null

    const evalItems: OrderItemEvalInput[] = itemsToCreate.map((it) => ({
      productId: it.productId,
      variantId: it.variantId,
      quantity: it.quantity,
      priceCents: it.priceCents,
      productName: it.productName || undefined,
      variantName: it.variantName || undefined,
    }))

    // Use transaction to ensure order creation and coupon reservation are strictly atomic
    const order = await prisma.$transaction(async (tx) => {
      let subtotalCents = totalCents
      let discountCents = 0
      let finalPayableCents = totalCents
      let couponId: string | null = null
      let couponCodeApplied: string | null = null
      let couponSnapshot: string | null = null
      const itemAllocationsMap = new Map<string, number>()

      if (rawCouponCode) {
        const reservation = await validateAndReserveCoupon(tx, {
          code: rawCouponCode,
          email: emailValidation.normalized!,
          items: evalItems,
        })

        if (!reservation.success || !reservation.couponId) {
          throw new Error(reservation.evaluation.error || "Mã giảm giá không hợp lệ hoặc đã hết hạn.")
        }

        const ev = reservation.evaluation
        subtotalCents = ev.subtotalCents
        discountCents = ev.discountCents
        finalPayableCents = ev.totalCents
        couponId = ev.couponId || reservation.couponId || null
        couponCodeApplied = ev.code
        couponSnapshot = JSON.stringify(ev.couponSnapshot)

        // INVARIANT: Buff orders cannot be discounted to 0đ / below 1.000đ to prevent free-buff coupon abuse
        if (hasBuff && finalPayableCents < 1000) {
          throw new Error("Mã giảm giá này không áp dụng giảm toàn bộ đơn Buff Token (thanh toán tối thiểu 1.000đ).")
        }

        for (const alloc of ev.allocations) {
          itemAllocationsMap.set(alloc.variantId, alloc.discountCents)
        }

        return await tx.order.create({
          data: {
            code,
            email: emailValidation.normalized!,
            subtotalCents,
            discountCents,
            totalCents: finalPayableCents,
            status: "pending",
            accessToken,
            note: orderNote,
            inviteCode: validatedInviteCode,
            couponId,
            couponCode: couponCodeApplied,
            couponSnapshot,
            idempotencyKey,
            redemption: {
              create: {
                couponId: couponId!,
                email: emailValidation.normalized!,
                discountAmount: discountCents,
                status: "reserved",
              },
            },
            items: {
              create: itemsToCreate.map((it) => ({
                ...it,
                discountCents: itemAllocationsMap.get(it.variantId) || 0,
              })),
            },
          },
        })
      } else {
        return await tx.order.create({
          data: {
            code,
            email: emailValidation.normalized!,
            subtotalCents: totalCents,
            discountCents: 0,
            totalCents: totalCents,
            status: "pending",
            accessToken,
            note: orderNote,
            inviteCode: validatedInviteCode,
            idempotencyKey,
            items: {
              create: itemsToCreate.map((it) => ({
                ...it,
                discountCents: 0,
              })),
            },
          },
        })
      }
    })

    const response = NextResponse.json({
      id: order.id,
      code: order.code,
      accessToken,
      totalCents: order.totalCents,
      discountCents: order.discountCents,
      subtotalCents: order.subtotalCents,
      couponCode: order.couponCode,
    })

    // Set secure HttpOnly cookie for order access
    response.cookies.set(`order_access_${order.id}`, accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 30 * 24 * 60 * 60, // 30 days
    })

    return response
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Lỗi hệ thống khi tạo đơn hàng"
    console.error("Create order error:", msg)
    return NextResponse.json({ error: msg }, { status: 400 })
  }
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url)
    const email = searchParams.get("email")
    const code = searchParams.get("code")

    const adminCheck = await verifyAdminRequest(req)
    const isAdmin = adminCheck.authenticated

    // Parse cookies strictly into a key-value map
    const cookieHeader = req.headers.get("cookie") || ""
    const cookieMap = new Map<string, string>()
    if (cookieHeader) {
      const parts = cookieHeader.split(";").map((p) => p.trim())
      for (const p of parts) {
        const eqIdx = p.indexOf("=")
        if (eqIdx !== -1) {
          const k = p.slice(0, eqIdx).trim()
          const v = decodeURIComponent(p.slice(eqIdx + 1).trim())
          cookieMap.set(k, v)
        }
      }
    }

    // Case 1: Order code is provided (Direct order lookup)
    if (code) {
      const normalizedCode = code.trim().toUpperCase()
      const whereClause: { code: string; email?: string } = { code: normalizedCode }

      if (email) {
        const emailCheck = validateEmail(email)
        if (!emailCheck.valid) {
          return NextResponse.json({ error: emailCheck.error }, { status: 400 })
        }
        whereClause.email = emailCheck.normalized
      }

      const orders = await prisma.order.findMany({
        where: whereClause,
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          code: true,
          status: true,
          totalCents: true,
          createdAt: true,
        },
      })

      return NextResponse.json(orders)
    }

    // Case 2: Admin lookup by email
    if (isAdmin && email) {
      const emailCheck = validateEmail(email)
      if (!emailCheck.valid) {
        return NextResponse.json({ error: emailCheck.error }, { status: 400 })
      }

      const orders = await prisma.order.findMany({
        where: { email: emailCheck.normalized },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: {
          id: true,
          code: true,
          status: true,
          totalCents: true,
          createdAt: true,
        },
      })
      return NextResponse.json(orders)
    }

    // Case 3: Public email lookup without order code -> MUST verify possession of valid order_access cookie
    if (email) {
      const emailCheck = validateEmail(email)
      if (!emailCheck.valid) {
        return NextResponse.json({ error: emailCheck.error }, { status: 400 })
      }

      // Fetch candidates belonging to this email
      const candidates = await prisma.order.findMany({
        where: { email: emailCheck.normalized },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: {
          id: true,
          code: true,
          status: true,
          totalCents: true,
          createdAt: true,
          accessToken: true,
        },
      })

      // Strictly verify that caller possesses the exact matching accessToken cookie for each order
      const authorizedOrders = candidates.filter((o) => {
        if (!o.accessToken) return false
        const cookieVal = cookieMap.get(`order_access_${o.id}`)
        return cookieVal === o.accessToken
      })

      if (authorizedOrders.length === 0) {
        return NextResponse.json(
          {
            error:
              "Không thể xác thực quyền truy cập lịch sử đơn hàng. Vui lòng nhập mã đơn hàng cụ thể (ví dụ: AGXXXXXX) hoặc tra cứu từ thiết bị bạn đã đặt mua.",
          },
          { status: 401 }
        )
      }

      return NextResponse.json(
        authorizedOrders.map((o) => {
          const { accessToken, ...rest } = o
          void accessToken
          return rest
        })
      )
    }

    return NextResponse.json(
      { error: "Vui lòng cung cấp mã đơn hàng hoặc email để tra cứu" },
      { status: 400 }
    )
  } catch (err) {
    console.error("Lookup orders error:", err)
    return NextResponse.json({ error: "Lỗi hệ thống khi tra cứu đơn hàng" }, { status: 500 })
  }
}
