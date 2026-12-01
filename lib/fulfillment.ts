import { prisma } from './db'
import { Prisma } from '@prisma/client'

export const VALID_ORDER_STATUSES = ['pending', 'partially_paid', 'processing', 'paid', 'cancelled', 'refunded'] as const
export type OrderStatus = (typeof VALID_ORDER_STATUSES)[number]

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  pending: ['partially_paid', 'processing', 'paid', 'cancelled'],
  partially_paid: ['processing', 'paid', 'cancelled'],
  processing: ['paid', 'refunded'],
  paid: ['refunded'], // Đơn đã thanh toán là bất biến (Immutable), không thể hủy, chỉ có thể hoàn tiền nếu phát sinh sự cố
  cancelled: [], // Terminal state - Không thể thao tác
  refunded: [],  // Terminal state - Không thể thao tác
}

/**
 * Validates whether an order status transition is allowed by the lifecycle state machine.
 */
export function validateStatusTransition(currentStatus: string, targetStatus: string): { valid: boolean; error?: string } {
  if (!VALID_ORDER_STATUSES.includes(targetStatus as OrderStatus)) {
    return {
      valid: false,
      error: `Trạng thái "${targetStatus}" không hợp lệ. Cho phép: ${VALID_ORDER_STATUSES.join(', ')}`,
    }
  }

  if (currentStatus === targetStatus) {
    return { valid: true } // No-op transition
  }

  const allowed = ALLOWED_TRANSITIONS[currentStatus] || []
  if (!allowed.includes(targetStatus)) {
    return {
      valid: false,
      error: `Không thể chuyển trạng thái đơn hàng từ "${currentStatus}" sang "${targetStatus}"`,
    }
  }

  return { valid: true }
}

export function appendOrderNote(currentNote: string | null | undefined, newMsg: string): string {
  if (!currentNote || !currentNote.trim()) return newMsg
  if (currentNote.includes(newMsg)) return currentNote
  return `${currentNote.trim()} | ${newMsg}`
}

export async function updateOrderNote(
  db: Prisma.TransactionClient | typeof prisma,
  orderId: string,
  baseNote: string | null | undefined,
  newMsg: string
) {
  try {
    const cur = await db.order.findUnique({ where: { id: orderId }, select: { note: true } })
    const updatedNote = appendOrderNote(cur?.note ?? baseNote, newMsg)
    await db.order.update({
      where: { id: orderId },
      data: { note: updatedNote },
    })
  } catch (err) {
    console.error(`[updateOrderNote Error for order ${orderId}]`, err)
  }
}

/**
 * Shared transactional fulfillment logic for orders.
 * Assigns available serials to order items atomically.
 */
export async function fulfillOrder(
  orderId: string,
  txClient?: Prisma.TransactionClient
): Promise<{ success: boolean; fullyFulfilled: boolean; status: OrderStatus; deliveredSerials: number; neededSerials: number; error?: string }> {
  const db = txClient || prisma

  const order = await db.order.findUnique({
    where: { id: orderId },
    include: {
      items: {
        include: {
          product: { select: { deliveryType: true, fulfillmentType: true } },
          variant: {
            select: {
              tokenAmountB: true,
              provider: true,
              providerProductId: true,
              providerStock: true,
              connectionId: true,
              sourceProductId: true,
              sourceProduct: { select: { externalId: true, provider: true } },
              connection: { select: { id: true, provider: true, baseUrl: true, apiKeyEncrypted: true, isEnabled: true } },
            },
          },
          buffFulfillment: true,
          serials: true,
        },
      },
    },
  })

  if (!order) {
    return { success: false, fullyFulfilled: false, status: 'pending', deliveredSerials: 0, neededSerials: 0, error: 'Order not found' }
  }

  // INVARIANT: Terminal states (cancelled, refunded) must never be fulfilled or resurrected
  if (order.status === 'cancelled' || order.status === 'refunded') {
    return {
      success: false,
      fullyFulfilled: false,
      status: order.status as OrderStatus,
      deliveredSerials: 0,
      neededSerials: 0,
      error: `Cannot fulfill order in terminal state: ${order.status}`,
    }
  }

  let totalDelivered = 0
  let totalNeeded = 0

  for (const item of order.items) {
    const isHaiVan =
      item.variant?.provider === 'haivan' ||
      item.variant?.provider === 'shopbot' ||
      item.variant?.connection?.provider === 'haivan' ||
      item.variant?.connection?.provider === 'shopbot' ||
      item.variant?.sourceProduct?.provider === 'haivan' ||
      item.variant?.sourceProduct?.provider === 'shopbot' ||
      Boolean(item.variant?.connection?.baseUrl?.toLowerCase().includes('haivankhosi'))
    const isShopXoaiNon =
      item.variant?.provider === 'shopxoainon' ||
      item.variant?.provider === 'xoainon' ||
      item.variant?.connection?.provider === 'shopxoainon' ||
      item.variant?.connection?.provider === 'xoainon' ||
      item.variant?.sourceProduct?.provider === 'shopxoainon' ||
      item.variant?.sourceProduct?.provider === 'xoainon' ||
      Boolean(item.variant?.connection?.baseUrl?.toLowerCase().includes('shopxoainon'))
    const isAccgiare =
      item.variant?.provider === 'accgiare' ||
      item.variant?.connection?.provider === 'accgiare' ||
      item.variant?.sourceProduct?.provider === 'accgiare' ||
      Boolean(item.variant?.connection?.baseUrl?.toLowerCase().includes('accgiare.id.vn'))
    const isFatcat = item.variant?.provider === 'fatcat' || item.product.deliveryType === 'fatcat'
    const isDino =
      !isHaiVan &&
      !isShopXoaiNon &&
      !isAccgiare &&
      (item.variant?.provider === 'dino' ||
        item.variant?.connection?.provider === 'dino' ||
        item.variant?.sourceProduct?.provider === 'dino')
    const isShopTool =
      item.variant?.provider === 'shoptool' ||
      item.variant?.provider === 'shoptoolgiare' ||
      item.variant?.connection?.provider === 'shoptool' ||
      item.variant?.connection?.provider === 'shoptoolgiare' ||
      item.variant?.sourceProduct?.provider === 'shoptool' ||
      item.variant?.sourceProduct?.provider === 'shoptoolgiare'
    const isBuff = Boolean(
      !isHaiVan && (
        item.tokenAmountB != null ||
        item.variant?.tokenAmountB != null ||
        item.product.fulfillmentType === 'buff' ||
        item.variant?.sourceProduct?.externalId === 'buff_muse'
      )
    )

    totalNeeded += item.quantity

    if (isBuff) {
      // -------------------------------------------------------------
      // BUFF TOKEN MUSE AI FULFILLMENT (Atomic Lock + Exact Token B)
      // -------------------------------------------------------------
      if (
        item.buffFulfillment &&
        ['processing', 'succeeded', 'submitting', 'needs_review'].includes(item.buffFulfillment.status)
      ) {
        // Already claimed / submitted - Prevent duplicate API call
        totalDelivered += item.quantity
        continue
      }

      let baseB = item.tokenAmountB || item.variant?.tokenAmountB || null
      if (baseB == null) {
        const bMatch = (item.variantName || '').match(/(\d+)\s*b\b/i)
        if (bMatch) {
          baseB = parseInt(bMatch[1], 10)
        }
      }
      if (baseB == null) baseB = 1
      const tokenAmountB = baseB * (item.quantity || 1)
      let inviteCode = (item.inviteCode || order.inviteCode || '').trim().toUpperCase()
      if (!inviteCode) {
        const m = (order.note || '').match(/\b([A-Z0-9]{4,20})\b/i)
        if (m) inviteCode = m[1].toUpperCase()
      }

      if (!inviteCode) {
        await updateOrderNote(
          db,
          orderId,
          order.note,
          `[Chờ khách cung cấp mã mời]: Đơn hàng Buff Token Muse AI cần Mã mời (Invite Code). Vui lòng cập nhật mã mời để hệ thống tự động buff token.`
        )
        continue
      }

      try {
        const {
          notifyAdminNewBuffOrder,
          notifyTelegramAutoBuffStatus,
        } = await import('./buff-notify')
        const { getBuffStatsForDate, getVietnamDateKey } = await import('./buff-stats')
        const { buyShopToolBuff, getShopToolActiveConnection } = await import('./shoptool')
        const {
          ACCGIARE_BUFF_VARIANT_ID,
          ACCGIARE_BUFF_WHOLESALE_PER_B,
          createAccgiareOrder,
          getAccgiareActiveConnection,
        } = await import('./accgiare-affiliate')
        const { decryptSecret } = await import('./crypto')

        // Manual queue only if explicitly marked [BUFF_ADMIN_NOTIFY] or variant.provider === 'manual'
        const forceManualQueue = Boolean(
          (order.note && order.note.includes('[BUFF_ADMIN_NOTIFY]')) ||
          item.variant?.provider === 'manual'
        )

        let shopToolConfig: { baseUrl: string; apiKey: string } | null = null
        let accgiareBuffConfig: { baseUrl: string; apiKey: string } | null = null

        if (!forceManualQueue) {
          // Prefer AccGiaRe Affiliate API whenever an active AccGiaRe connection exists
          if (
            item.variant?.connection?.isEnabled &&
            item.variant.connection.apiKeyEncrypted &&
            (item.variant.connection.provider === 'accgiare' ||
              item.variant.connection.baseUrl?.toLowerCase().includes('accgiare.id.vn'))
          ) {
            try {
              accgiareBuffConfig = {
                baseUrl: item.variant.connection.baseUrl.trim().replace(/\/+$/, ''),
                apiKey: decryptSecret(item.variant.connection.apiKeyEncrypted),
              }
            } catch {}
          }
          if (!accgiareBuffConfig) {
            const activeAccgiare = await getAccgiareActiveConnection()
            accgiareBuffConfig = activeAccgiare.config
          }

          if (!accgiareBuffConfig) {
            const isExplicitShopTool =
              item.variant?.provider === 'shoptool' ||
              item.variant?.provider === 'shoptoolgiare' ||
              item.variant?.connection?.provider === 'shoptool' ||
              item.variant?.connection?.provider === 'shoptoolgiare'

            if (isExplicitShopTool) {
              if (item.variant?.connection?.isEnabled && item.variant.connection.apiKeyEncrypted) {
                try {
                  shopToolConfig = {
                    baseUrl: item.variant.connection.baseUrl.trim().replace(/\/+$/, ''),
                    apiKey: decryptSecret(item.variant.connection.apiKeyEncrypted),
                  }
                } catch {}
              }
              if (!shopToolConfig) {
                const activeConn = await getShopToolActiveConnection()
                shopToolConfig = activeConn.config
              }
            }
          }
        }

        const hasAutoProvider = Boolean(accgiareBuffConfig || shopToolConfig)

        // Atomic claim lock: guarantees at most ONE caller ever processes/notifies this buff item
        const partnerRef = `${order.code}-${item.id}`
        let buffRec = item.buffFulfillment
        if (!buffRec) {
          try {
            buffRec = await db.buffFulfillment.create({
              data: {
                orderItemId: item.id,
                orderId: order.id,
                inviteCode,
                tokenAmountB,
                status: hasAutoProvider ? 'submitting' : 'pending',
                usedMethod: accgiareBuffConfig ? 'accgiare_auto' : shopToolConfig ? null : 'manual_queue',
                partnerRef,
              },
            })
          } catch (createErr: unknown) {
            if (typeof createErr === 'object' && createErr !== null && 'code' in createErr && (createErr as { code: string }).code === 'P2002') {
              totalDelivered += item.quantity
              continue
            }
            throw createErr
          }
        } else if (hasAutoProvider) {
          const claimed = await db.buffFulfillment.updateMany({
            where: {
              id: buffRec.id,
              status: { in: ['pending', 'failed'] },
            },
            data: { status: 'submitting', errorMessage: null },
          })
          if (claimed.count === 0) {
            totalDelivered += item.quantity
            continue
          }
        } else {
          // Retry Telegram delivery if a previous manual_queue attempt failed or hadn't sent yet
          if (buffRec.status === 'pending' && buffRec.usedMethod === 'manual_queue') {
            await notifyAdminNewBuffOrder({
              orderId: order.id,
              orderCode: order.code,
              email: order.email,
              totalCents: order.totalCents,
              inviteCode: buffRec.inviteCode,
              tokenAmountB: buffRec.tokenAmountB,
            }).catch((err) => {
              console.error('[Fulfillment Buff Retry Notify Error]:', err)
            })
          }
          totalDelivered += item.quantity
          continue
        }

        if (!hasAutoProvider) {
          // Manual Admin Buff Fallback (when explicitly set to manual or no API Key configured)
          totalDelivered += item.quantity
          await updateOrderNote(
            db,
            orderId,
            order.note,
            `[Chờ Admin Buff ${tokenAmountB}B]: Mã mời ${inviteCode} · Đã gửi thông báo để Admin tiến hành nạp.`
          )
          await notifyAdminNewBuffOrder({
            orderId: order.id,
            orderCode: order.code,
            email: order.email,
            totalCents: order.totalCents,
            inviteCode,
            tokenAmountB,
          }).catch((err) => {
            console.error('[Fulfillment Buff Notify Error]:', err)
          })
          continue
        }

        if (accgiareBuffConfig) {
          // AccGiaRe Auto-Buff Flow
          const buffRes = await createAccgiareOrder(accgiareBuffConfig, {
            variantId: ACCGIARE_BUFF_VARIANT_ID,
            quantity: tokenAmountB,
            clientOrderId: partnerRef,
            customerEmail: order.email,
            inviteCode,
            note: `Buff ${tokenAmountB}B - Invite: ${inviteCode}`,
          })

          if (buffRes.success) {
            const remoteStatus = (buffRes.status || '').toLowerCase()
            const isImmediateDone =
              remoteStatus === 'delivered' ||
              remoteStatus === 'completed' ||
              remoteStatus === 'succeeded' ||
              remoteStatus === 'done'
            const remoteOrderId = buffRes.orderId || (buffRes.orderNumber ? String(buffRes.orderNumber) : '')
            const displaySourceCode = buffRes.orderNumber ? String(buffRes.orderNumber) : remoteOrderId
            const providerCostVnd = buffRes.totalCostVnd ?? tokenAmountB * ACCGIARE_BUFF_WHOLESALE_PER_B

            await db.buffFulfillment.update({
              where: { id: buffRec.id },
              data: {
                status: isImmediateDone ? 'succeeded' : 'processing',
                providerOrderCode: remoteOrderId || null,
                usedMethod: 'accgiare_auto',
                completedB: isImmediateDone ? (buffRes.completedB ?? tokenAmountB) : (buffRes.completedB ?? 0),
                lastCheckedAt: new Date(),
              },
            })
            totalDelivered += item.quantity

            await updateOrderNote(
              db,
              orderId,
              order.note,
              `[AccGiaRe Auto-Buff ${tokenAmountB}B]: Đã đẩy lệnh #${displaySourceCode || 'API'} · Mã mời: ${inviteCode} · Chi ví: ${providerCostVnd.toLocaleString('vi-VN')}đ.`
            )

            const stats = isImmediateDone
              ? await getBuffStatsForDate(getVietnamDateKey()).catch(() => undefined)
              : undefined

            await notifyTelegramAutoBuffStatus({
              orderId: order.id,
              orderCode: order.code,
              email: order.email,
              totalCents: order.totalCents,
              inviteCode,
              tokenAmountB,
              providerOrderCode: displaySourceCode || null,
              providerCostVnd,
              remainingWalletVnd: buffRes.remainingWalletBalanceVnd ?? null,
              providerLabel: 'AccGiaRe API',
              status: isImmediateDone ? 'succeeded' : 'processing',
              stats,
            }).catch((err) => {
              console.error('[AutoBuff Telegram Notify Error]:', err)
            })
          } else {
            const errMsg = buffRes.isInsufficientBalance
              ? `Ví CTV AccGiaRe không đủ số dư (${buffRes.error || 'Thiếu tiền'})`
              : buffRes.error || 'Lỗi gửi lệnh buff sang AccGiaRe API'

            await db.buffFulfillment.update({
              where: { id: buffRec.id },
              data: {
                status: 'failed',
                usedMethod: 'accgiare_auto',
                errorMessage: errMsg,
                lastCheckedAt: new Date(),
              },
            })
            totalDelivered += item.quantity
            await updateOrderNote(
              db,
              orderId,
              order.note,
              `[NGOẠI LỆ AUTO-BUFF ACCGIARE - ${tokenAmountB}B]: ${errMsg} · Mã mời: ${inviteCode}`
            )
            await notifyTelegramAutoBuffStatus({
              orderId: order.id,
              orderCode: order.code,
              email: order.email,
              totalCents: order.totalCents,
              inviteCode,
              tokenAmountB,
              providerLabel: 'AccGiaRe API',
              status: 'failed',
              errorMessage: errMsg,
            }).catch((err) => {
              console.error('[AutoBuff Telegram Failed Notify Error]:', err)
            })
          }
          continue
        }

        // ShopTool API Flow (if explicitly linked to a ShopTool variant)
        if (shopToolConfig) {
          const buffRes = await buyShopToolBuff(shopToolConfig, {
            invite_code: inviteCode,
            quantity: tokenAmountB,
            mode: 'auto',
          })

          if (buffRes.success) {
            await db.buffFulfillment.update({
              where: { id: buffRec.id },
              data: {
                status: 'processing',
                providerOrderCode: buffRes.order_code,
                usedMethod: buffRes.used_method,
                lastCheckedAt: new Date(),
              },
            })
            totalDelivered += item.quantity
            await updateOrderNote(
              db,
              orderId,
              order.note,
              `[ShopTool - Buff ${tokenAmountB}B]: Đã gửi lệnh buff thành công (Mã đơn: ${buffRes.order_code}) · Mã mời: ${inviteCode} (${buffRes.used_method === 'credit' ? 'Credit 0đ' : 'Ví VND'}). Tiến trình đang chạy tự động.`
            )
            await notifyTelegramAutoBuffStatus({
              orderId: order.id,
              orderCode: order.code,
              email: order.email,
              totalCents: order.totalCents,
              inviteCode,
              tokenAmountB,
              providerOrderCode: buffRes.order_code || null,
              providerLabel: 'ShopTool API',
              status: 'processing',
            }).catch(() => {})
          } else {
            const isInsuff = buffRes.isInsufficientBalance || buffRes.isInsufficientCredits
            const errMsg = isInsuff ? 'Ví hoặc Credit ShopTool không đủ để buff' : buffRes.error || 'Lỗi gửi lệnh'
            await db.buffFulfillment.update({
              where: { id: buffRec.id },
              data: {
                status: 'failed',
                errorMessage: errMsg,
                lastCheckedAt: new Date(),
              },
            })
            totalDelivered += item.quantity
            await updateOrderNote(
              db,
              orderId,
              order.note,
              `[NGOẠI LỆ NGUỒN HÀNG SHOPTOOL - Buff ${tokenAmountB}B]: ${errMsg} · Mã mời: ${inviteCode}`
            )
            await notifyTelegramAutoBuffStatus({
              orderId: order.id,
              orderCode: order.code,
              email: order.email,
              totalCents: order.totalCents,
              inviteCode,
              tokenAmountB,
              providerLabel: 'ShopTool API',
              status: 'failed',
              errorMessage: errMsg,
            }).catch(() => {})
          }
        }
      } catch (buffErr) {
        const msg = buffErr instanceof Error ? buffErr.message : 'Buff API Exception'
        console.error(`[Fulfillment Buff Exception]`, msg)
      }
      continue
    }

    const isSerialDelivery = item.product.deliveryType === 'serials' || isFatcat || isDino || isShopTool || isHaiVan || isShopXoaiNon || isAccgiare
    const alreadyDelivered = item.serials.length
    const needed = isSerialDelivery ? Math.max(0, item.quantity - alreadyDelivered) : 0

    if (needed > 0) {
      // 1. Try local serial inventory first
      const availableSerials = await db.serial.findMany({
        where: {
          variantId: item.variantId,
          status: 'available',
        },
        take: needed,
      })

      let localDelivered = 0
      if (availableSerials.length > 0) {
        const serialIds = availableSerials.map((s) => s.id)
        const updateResult = await db.serial.updateMany({
          where: { id: { in: serialIds }, status: 'available' },
          data: {
            status: 'sold',
            orderItemId: item.id,
          },
        })
        localDelivered = updateResult.count
      }

      const remainingNeeded = needed - localDelivered

      // 2. FatCat live purchase
      const isLiveBuyActive = process.env.ENABLE_FATCAT_LIVE_BUY === 'true'
      if (isFatcat && item.variant?.providerProductId && remainingNeeded > 0) {
        if (!isLiveBuyActive) {
          await updateOrderNote(
            db,
            orderId,
            order.note,
            '[Kênh giao hàng FatCat chưa kích hoạt]: Cần xuất kho thủ công hoặc bật ENABLE_FATCAT_LIVE_BUY.'
          )
          continue
        }
        try {
          const { buyFatcatProduct } = await import('./fatcat')
          const requestId = `${order.code}-${item.id}`
          const buyRes = await buyFatcatProduct(item.variant.providerProductId, remainingNeeded, requestId)

          if (buyRes.success && buyRes.order && Array.isArray(buyRes.order.items) && buyRes.order.items.length > 0) {
            for (const credential of buyRes.order.items) {
              await db.serial.create({
                data: {
                  variantId: item.variantId,
                  orderItemId: item.id,
                  content: credential,
                  status: 'sold',
                },
              })
            }
            totalDelivered += alreadyDelivered + localDelivered + buyRes.order.items.length
          } else {
            console.error(`[Fulfillment FatCat Error] Đơn ${order.code}: ${buyRes.error}`)

            // Reverse sync immediately if out of stock is reported by provider API
            const isOutOfStockMsg = /hết hàng|out of stock|stock.*0|không đủ|kho rỗng/i.test(buyRes.error || '')
            if (isOutOfStockMsg && item.variant && item.variant.providerProductId) {
              try {
                const { recordSourceStockUpdate } = await import('./inventory-pipeline')
                if (item.connectionId) {
                  await recordSourceStockUpdate({
                    connectionId: item.connectionId,
                    externalId: String(item.variant.providerProductId),
                    sourceStock: 0,
                    reason: 'fulfillment_out_of_stock',
                  })
                }
              } catch (reverseErr) {
                console.error(`[Fulfillment Reverse Sync Error]`, reverseErr)
              }
            }

            await updateOrderNote(
              db,
              orderId,
              order.note,
              `[NGOẠI LỆ NGUỒN HÀNG]: Đại lý báo "${buyRes.error || 'Mua thất bại'}". Đã nhận thanh toán nhưng chưa giao được. Chờ đối soát hoặc hoàn tiền thủ công.`
            )
            totalDelivered += alreadyDelivered + localDelivered
          }
        } catch (fatcatErr) {
          const msg = fatcatErr instanceof Error ? fatcatErr.message : 'FatCat API Exception'
          console.error(`[Fulfillment FatCat Exception]`, msg)
          totalDelivered += alreadyDelivered + localDelivered
        }
      } else if (isDino && remainingNeeded > 0) {
        // 3. Dino live purchase
        const dinoProductId =
          item.variant?.sourceProduct?.externalId ||
          (item.variant?.providerProductId ? String(item.variant.providerProductId) : '')

        if (dinoProductId) {
          try {
            const { buyDinoProduct, getDinoActiveConnection } = await import('./dino')
            const { decryptSecret } = await import('./crypto')

            let dinoConfig = null
            if (item.variant?.connection?.isEnabled && item.variant.connection.apiKeyEncrypted) {
              try {
                dinoConfig = {
                  baseUrl: item.variant.connection.baseUrl.trim().replace(/\/+$/, ''),
                  apiKey: decryptSecret(item.variant.connection.apiKeyEncrypted),
                }
              } catch {
                // fallback to active connection
              }
            }

            if (!dinoConfig) {
              const activeConn = await getDinoActiveConnection()
              dinoConfig = activeConn.config
            }

            if (!dinoConfig) {
              await updateOrderNote(
                db,
                orderId,
                order.note,
                '[Kênh giao hàng Dino chưa kết nối]: Chưa tìm thấy cấu hình đại lý Dino Store hợp lệ.'
              )
              totalDelivered += alreadyDelivered + localDelivered
              continue
            }

            const partnerRef = `${order.code}-${item.id}`
            const buyRes = await buyDinoProduct(dinoConfig, {
              partner_ref: partnerRef,
              product_id: dinoProductId,
              quantity: remainingNeeded,
              email: order.email,
              customer_email: order.email,
            })

            if (buyRes.success) {
              const dinoOrder = buyRes.order
              const dinoCode = dinoOrder?.order_code || dinoOrder?.id || 'N/A'
              const credentials = buyRes.credentials || []

              if (credentials.length > 0) {
                for (const credential of credentials) {
                  await db.serial.create({
                    data: {
                      variantId: item.variantId,
                      orderItemId: item.id,
                      content: credential,
                      status: 'sold',
                    },
                  })
                }
                totalDelivered += alreadyDelivered + localDelivered + credentials.length
              } else {
                // Manual fulfillment by Dino (e.g. Youtube Premium invite sent to Gmail)
                const deliveryNote = `[Dino #${dinoCode}]: Đơn hàng đang được kích hoạt qua Gmail (${order.email}). Đại lý Dino sẽ gửi email/lời mời gia đình vào hộp thư của bạn (vui lòng kiểm tra cả mục Spam).`
                await db.serial.create({
                  data: {
                    variantId: item.variantId,
                    orderItemId: item.id,
                    content: deliveryNote,
                    status: 'sold',
                  },
                })
                totalDelivered += alreadyDelivered + localDelivered + remainingNeeded
              }

              const balanceLeft = typeof dinoOrder?.remaining_balance === 'number' ? `${dinoOrder.remaining_balance.toLocaleString('vi-VN')} đ` : 'N/A'
              await updateOrderNote(
                db,
                orderId,
                order.note,
                `[Đã gửi đơn sang Dino API thành công]: Mã đơn Dino: ${dinoCode}. Số dư ví Dino còn lại: ${balanceLeft}. Trạng thái đại lý: ${dinoOrder?.status || 'Chờ xử lý manual'}.`
              )
            } else {
              console.error(`[Fulfillment Dino Error] Đơn ${order.code}: ${buyRes.error}`)

              if (buyRes.isOutOfStock) {
                try {
                  const { recordSourceStockUpdate } = await import('./inventory-pipeline')
                  const connId = item.connectionId || item.variant?.connectionId
                  if (connId) {
                    await recordSourceStockUpdate({
                      connectionId: connId,
                      externalId: dinoProductId,
                      sourceStock: 0,
                      reason: 'fulfillment_out_of_stock',
                    })
                  }
                } catch (reverseErr) {
                  console.error(`[Fulfillment Dino Reverse Sync Error]`, reverseErr)
                }
              }

              const isInsuff = buyRes.isInsufficientBalance
              const noteMsg = isInsuff
                ? `[NGOẠI LỆ NGUỒN HÀNG DINO]: Số dư ví Dino không đủ (${buyRes.error || 'Thiếu số dư'}). Vào Telegram Bot Dino gõ /napapi [số_tiền] để nạp tiền vào ví chung, sau đó bấm Giao Lại đơn hàng.`
                : `[NGOẠI LỆ NGUỒN HÀNG DINO]: Đại lý báo "${buyRes.error || 'Mua thất bại'}". Đã nhận thanh toán nhưng chưa giao được. Chờ đối soát hoặc hoàn tiền thủ công.`

              await updateOrderNote(db, orderId, order.note, noteMsg)
              totalDelivered += alreadyDelivered + localDelivered
            }
          } catch (dinoErr) {
            const msg = dinoErr instanceof Error ? dinoErr.message : 'Dino API Exception'
            console.error(`[Fulfillment Dino Exception]`, msg)
            totalDelivered += alreadyDelivered + localDelivered
          }
        } else {
          totalDelivered += alreadyDelivered + localDelivered
        }
      } else if (isShopTool && remainingNeeded > 0) {
        // 4. ShopTool live purchase / buff execution
        const shopToolCode =
          item.variant?.sourceProduct?.externalId ||
          (item.variant?.providerProductId ? String(item.variant.providerProductId) : '')

        try {
          const { buyShopToolAccount, getShopToolActiveConnection } = await import('./shoptool')
          const { decryptSecret } = await import('./crypto')

          let shopToolConfig = null
          if (item.variant?.connection?.isEnabled && item.variant.connection.apiKeyEncrypted) {
            try {
              shopToolConfig = {
                baseUrl: item.variant.connection.baseUrl.trim().replace(/\/+$/, ''),
                apiKey: decryptSecret(item.variant.connection.apiKeyEncrypted),
              }
            } catch {
              // fallback to active connection
            }
          }

          if (!shopToolConfig) {
            const activeConn = await getShopToolActiveConnection()
            shopToolConfig = activeConn.config
          }

          if (!shopToolConfig) {
            await updateOrderNote(
              db,
              orderId,
              order.note,
              '[Kênh giao hàng ShopTool chưa kết nối]: Chưa tìm thấy cấu hình đại lý ShopTool Giá Rẻ hợp lệ.'
            )
            totalDelivered += alreadyDelivered + localDelivered
            continue
          }

          // Ready-made account buy
          const buyRes = await buyShopToolAccount(shopToolConfig, {
            product_code: shopToolCode,
            quantity: remainingNeeded,
          })

          if (buyRes.success && buyRes.credentials && buyRes.credentials.length > 0) {
            for (const cred of buyRes.credentials) {
              await db.serial.create({
                data: {
                  variantId: item.variantId,
                  orderItemId: item.id,
                  content: cred,
                  status: 'sold',
                },
              })
            }
            totalDelivered += alreadyDelivered + localDelivered + buyRes.credentials.length
            await updateOrderNote(
              db,
              orderId,
              order.note,
              `[Đã mua tài khoản từ ShopTool thành công]: Mã đơn: ${buyRes.order_code}`
            )
          } else {
            const noteMsg = buyRes.isInsufficientBalance
              ? `[NGOẠI LỆ NGUỒN HÀNG SHOPTOOL]: Số dư ví ShopTool không đủ để mua tài khoản (${buyRes.error}). Vui lòng nạp tiền vào ShopTool và bấm Giao Lại đơn hàng.`
              : `[NGOẠI LỆ NGUỒN HÀNG SHOPTOOL]: Đại lý báo lỗi "${buyRes.error || 'Mua thất bại'}".`

            await updateOrderNote(db, orderId, order.note, noteMsg)
            totalDelivered += alreadyDelivered + localDelivered
          }
        } catch (shopToolErr) {
          const msg = shopToolErr instanceof Error ? shopToolErr.message : 'ShopTool API Exception'
          console.error('[Fulfillment ShopTool Exception]', msg)
          totalDelivered += alreadyDelivered + localDelivered
        }
      } else if (isHaiVan && remainingNeeded > 0) {
        // 5. Hải Vân Kho Sỉ (Shop Bot API) live purchase
        const haivanProductId =
          item.variant?.sourceProduct?.externalId ||
          (item.variant?.providerProductId ? String(item.variant.providerProductId) : '')

        if (haivanProductId) {
          try {
            const { buyHaiVanProduct, getHaiVanActiveConnection } = await import('./haivan')
            const { decryptSecret } = await import('./crypto')

            let haivanConfig = null
            if (item.variant?.connection?.isEnabled && item.variant.connection.apiKeyEncrypted) {
              try {
                haivanConfig = {
                  baseUrl: item.variant.connection.baseUrl.trim().replace(/\/+$/, ''),
                  apiKey: decryptSecret(item.variant.connection.apiKeyEncrypted),
                }
              } catch {
                // fallback to active connection
              }
            }

            if (!haivanConfig) {
              const activeConn = await getHaiVanActiveConnection()
              haivanConfig = activeConn.config
            }

            if (!haivanConfig) {
              await updateOrderNote(
                db,
                orderId,
                order.note,
                '[Kênh giao hàng Hải Vân Kho Sỉ chưa kết nối]: Chưa tìm thấy cấu hình đại lý Hải Vân hợp lệ.'
              )
              totalDelivered += alreadyDelivered + localDelivered
              continue
            }

            const buyRes = await buyHaiVanProduct(haivanConfig, {
              product_id: haivanProductId,
              quantity: remainingNeeded,
              currency: 'vnd',
            })

            const isBuffItem = Boolean(
              item.tokenAmountB != null ||
              item.variant?.tokenAmountB != null ||
              item.product.fulfillmentType === 'buff' ||
              item.inviteCode ||
              order.inviteCode ||
              /buff/i.test(`${item.productName || ''} ${item.variantName || ''}`)
            )
            const tokenAmountB = item.tokenAmountB || item.variant?.tokenAmountB || 5
            let inviteCode = (item.inviteCode || order.inviteCode || '').trim().toUpperCase()
            if (!inviteCode) {
              const m = (order.note || '').match(/Mã mời(?: Muse)?:\s*([A-Z0-9]{4,20})/i) || (order.note || '').match(/\b([A-Z0-9]{4,20})\b/i)
              if (m) inviteCode = m[1].toUpperCase()
            }

            if (buyRes.success && buyRes.items && buyRes.items.length > 0) {
              for (const cred of buyRes.items) {
                await db.serial.create({
                  data: {
                    variantId: item.variantId,
                    orderItemId: item.id,
                    content: cred,
                    status: 'sold',
                  },
                })
              }
              totalDelivered += alreadyDelivered + localDelivered + buyRes.items.length

              const orderGroup = buyRes.order?.order_group || 'N/A'
              const balText =
                typeof buyRes.new_balance === 'number'
                  ? ` · Số dư ví Hải Vân còn lại: ${buyRes.new_balance.toLocaleString('vi-VN')}đ`
                  : ''

              if (isBuffItem) {
                await db.buffFulfillment.upsert({
                  where: { orderItemId: item.id },
                  create: {
                    orderItemId: item.id,
                    orderId: order.id,
                    inviteCode: inviteCode || 'CHƯA_CÓ',
                    tokenAmountB,
                    status: 'succeeded',
                    providerOrderCode: orderGroup,
                    usedMethod: 'haivan_api',
                    completedB: tokenAmountB,
                    lastCheckedAt: new Date(),
                  },
                  update: {
                    status: 'succeeded',
                    providerOrderCode: orderGroup,
                    usedMethod: 'haivan_api',
                    completedB: tokenAmountB,
                    lastCheckedAt: new Date(),
                  },
                })
              }

              const successNote = isBuffItem
                ? `[Hải Vân Kho Sỉ - Buff ${tokenAmountB}B]: Đã tạo đơn thành công (Mã đơn: ${orderGroup}${balText}) · Mã mời: ${inviteCode || 'N/A'}`
                : `[Đã mua từ Hải Vân Kho Sỉ thành công]: Mã đơn: ${orderGroup}${balText}`

              await updateOrderNote(db, orderId, order.note, successNote)
            } else {
              if (buyRes.isOutOfStock) {
                try {
                  const { recordSourceStockUpdate } = await import('./inventory-pipeline')
                  const connId = item.connectionId || item.variant?.connectionId
                  if (connId) {
                    await recordSourceStockUpdate({
                      connectionId: connId,
                      externalId: haivanProductId,
                      sourceStock: 0,
                      reason: 'fulfillment_out_of_stock',
                    })
                  }
                } catch (reverseErr) {
                  console.error('[Fulfillment HaiVan Reverse Sync Error]', reverseErr)
                }
              }

              if (isBuffItem) {
                await db.buffFulfillment.upsert({
                  where: { orderItemId: item.id },
                  create: {
                    orderItemId: item.id,
                    orderId: order.id,
                    inviteCode: inviteCode || 'CHƯA_CÓ',
                    tokenAmountB,
                    status: 'failed',
                    errorMessage: buyRes.error || 'Lỗi mua từ đại lý Hải Vân',
                  },
                  update: {
                    status: 'failed',
                    errorMessage: buyRes.error || 'Lỗi mua từ đại lý Hải Vân',
                  },
                })
              }

              const noteMsg = buyRes.isInsufficientBalance
                ? `[NGOẠI LỆ NGUỒN HÀNG HẢI VÂN]: Số dư ví Hải Vân không đủ (${buyRes.error}). Vui lòng nạp thêm tiền vào Hải Vân Kho Sỉ và bấm Giao Lại đơn hàng.`
                : `[NGOẠI LỆ NGUỒN HÀNG HẢI VÂN]: Đại lý báo lỗi "${buyRes.error || 'Mua thất bại'}".`

              const failNote = isBuffItem ? `${noteMsg} (Mã mời: ${inviteCode || 'N/A'})` : noteMsg
              await updateOrderNote(db, orderId, order.note, failNote)
              totalDelivered += alreadyDelivered + localDelivered
            }
          } catch (haivanErr) {
            const msg = haivanErr instanceof Error ? haivanErr.message : 'HaiVan API Exception'
            console.error('[Fulfillment HaiVan Exception]', msg)
            totalDelivered += alreadyDelivered + localDelivered
          }
        } else {
          totalDelivered += alreadyDelivered + localDelivered
        }
      } else if (isShopXoaiNon && remainingNeeded > 0) {
        // 6. Shop Xoài Non (ShopXoaiNon API v1) live purchase
        const xoainonVariantId =
          item.variant?.sourceProduct?.externalId ||
          (item.variant?.providerProductId ? String(item.variant.providerProductId) : '')

        if (xoainonVariantId) {
          try {
            const { buyShopXoaiNonProduct, getShopXoaiNonActiveConnection } = await import('./shopxoainon')
            const { decryptSecret } = await import('./crypto')

            let xoainonConfig = null
            if (item.variant?.connection?.isEnabled && item.variant.connection.apiKeyEncrypted) {
              try {
                xoainonConfig = {
                  baseUrl: item.variant.connection.baseUrl.trim().replace(/\/+$/, ''),
                  apiKey: decryptSecret(item.variant.connection.apiKeyEncrypted),
                }
              } catch {
                // fallback to active connection
              }
            }

            if (!xoainonConfig) {
              const activeConn = await getShopXoaiNonActiveConnection()
              xoainonConfig = activeConn.config
            }

            if (!xoainonConfig) {
              await db.order.update({
                where: { id: orderId },
                data: {
                  note: '[Kênh giao hàng Shop Xoài Non chưa kết nối]: Chưa tìm thấy cấu hình đại lý Shop Xoài Non hợp lệ.',
                },
              })
              totalDelivered += alreadyDelivered + localDelivered
              continue
            }

            const buyRes = await buyShopXoaiNonProduct(xoainonConfig, {
              variantId: xoainonVariantId,
              quantity: remainingNeeded,
              idempotencyKey: `${order.code}-${item.id}-${Date.now()}`,
            })

            if (buyRes.success && buyRes.items && buyRes.items.length > 0) {
              for (const cred of buyRes.items) {
                await db.serial.create({
                  data: {
                    variantId: item.variantId,
                    orderItemId: item.id,
                    content: cred,
                    status: 'sold',
                  },
                })
              }
              totalDelivered += alreadyDelivered + localDelivered + buyRes.items.length

              const orderIdStr = buyRes.order?.id || buyRes.order?.order_id || 'N/A'
              await updateOrderNote(
                db,
                orderId,
                order.note,
                `[Đã mua từ Shop Xoài Non thành công]: Mã đơn: #${orderIdStr}`
              )
            } else {
              if (buyRes.isOutOfStock) {
                try {
                  const { recordSourceStockUpdate } = await import('./inventory-pipeline')
                  const connId = item.connectionId || item.variant?.connectionId
                  if (connId) {
                    await recordSourceStockUpdate({
                      connectionId: connId,
                      externalId: xoainonVariantId,
                      sourceStock: 0,
                      reason: 'fulfillment_out_of_stock',
                    })
                  }
                } catch (reverseErr) {
                  console.error('[Fulfillment ShopXoaiNon Reverse Sync Error]', reverseErr)
                }
              }

              const noteMsg = buyRes.isInsufficientBalance
                ? `[NGOẠI LỆ NGUỒN HÀNG SHOP XOÀI NON]: Số dư ví Shop Xoài Non không đủ (${buyRes.error}). Vui lòng nạp thêm tiền vào Shop Xoài Non và bấm Giao Lại đơn hàng.`
                : `[NGOẠI LỆ NGUỒN HÀNG SHOP XOÀI NON]: Đại lý báo lỗi "${buyRes.error || 'Mua thất bại'}".`

              await updateOrderNote(db, orderId, order.note, noteMsg)
              totalDelivered += alreadyDelivered + localDelivered
            }
          } catch (xoainonErr) {
            const msg = xoainonErr instanceof Error ? xoainonErr.message : 'Shop Xoài Non API Exception'
            console.error('[Fulfillment ShopXoaiNon Exception]', msg)
            totalDelivered += alreadyDelivered + localDelivered
          }
        } else {
          totalDelivered += alreadyDelivered + localDelivered
        }
      } else if (isAccgiare && remainingNeeded > 0) {
        // 7. AccGiaRe Affiliate API v1 live purchase / polling
        const accgiareVariantId = item.variant?.sourceProduct?.externalId || ''

        if (accgiareVariantId) {
          try {
            const {
              createAccgiareOrder,
              getAccgiareActiveConnection,
              getAccgiareOrderStatus,
              getAccgiareRegStatus,
              isAccgiareRegJobCompleted,
            } = await import('./accgiare-affiliate')
            const { decryptSecret } = await import('./crypto')

            let accgiareConfig = null
            if (item.variant?.connection?.isEnabled && item.variant.connection.apiKeyEncrypted) {
              try {
                accgiareConfig = {
                  baseUrl: item.variant.connection.baseUrl.trim().replace(/\/+$/, ''),
                  apiKey: decryptSecret(item.variant.connection.apiKeyEncrypted),
                }
              } catch {
                // fallback to active connection
              }
            }

            if (!accgiareConfig) {
              const activeConn = await getAccgiareActiveConnection()
              accgiareConfig = activeConn.config
            }

            if (!accgiareConfig) {
              await updateOrderNote(
                db,
                orderId,
                order.note,
                '[Kênh AccGiaRe Affiliate chưa kết nối]: Chưa tìm thấy API Key hợp lệ.'
              )
              totalDelivered += alreadyDelivered + localDelivered
              continue
            }

            // Idempotency: check if this order item was already submitted to AccGiaRe
            const existingTagRegex = new RegExp(`\\[ACCGIARE_ORDER:${item.id}:([^|\\]]+)`)
            const tagMatch = (order.note || '').match(existingTagRegex)
            const existingRemoteOrderId = tagMatch?.[1]?.trim() || ''

            const apiRes = existingRemoteOrderId
              ? await getAccgiareOrderStatus(accgiareConfig, existingRemoteOrderId)
              : await createAccgiareOrder(accgiareConfig, {
                  variantId: accgiareVariantId,
                  quantity: remainingNeeded,
                  clientOrderId: `${order.code}-${item.id}`,
                  customerEmail: order.email,
                })

            if (apiRes.success) {
              const remoteOrderId = apiRes.orderId || existingRemoteOrderId || 'N/A'
              const remoteNum = apiRes.orderNumber ?? remoteOrderId
              const existingRegTagMatch = (order.note || '').match(/\[ACCGIARE_REG:([^\]]+)\]/)
              const effectiveRegToken = apiRes.regToken || existingRegTagMatch?.[1]?.trim() || ''

              if (!existingRemoteOrderId) {
                const regTag = effectiveRegToken ? ` [ACCGIARE_REG:${effectiveRegToken}]` : ''
                await updateOrderNote(
                  db,
                  orderId,
                  order.note,
                  `[ACCGIARE_ORDER:${item.id}:${remoteOrderId}|#${remoteNum}]${regTag}`
                )
              }

              const deliverables = apiRes.deliverables || []
              if (deliverables.length > 0) {
                for (const cred of deliverables) {
                  await db.serial.create({
                    data: {
                      variantId: item.variantId,
                      orderItemId: item.id,
                      content: cred,
                      status: 'sold',
                    },
                  })
                }
                totalDelivered += alreadyDelivered + localDelivered + remainingNeeded
              } else if (apiRes.status === 'delivered' || apiRes.status === 'completed') {
                const isMuseVipService =
                  item.product.deliveryType === 'service' || Boolean(order.note?.includes('[MUSE_VIP]'))

                if (isMuseVipService) {
                  const regRes = await getAccgiareRegStatus(accgiareConfig, effectiveRegToken || remoteOrderId)
                  if (regRes.success && isAccgiareRegJobCompleted(regRes.job)) {
                    const inviteSuffix = regRes.job?.invite_code ? ` · Mã mời: ${regRes.job.invite_code}` : ''
                    await db.serial.create({
                      data: {
                        variantId: item.variantId,
                        orderItemId: item.id,
                        content: `Đơn #${remoteNum} đã hoàn tất kích hoạt cho Gmail ${order.email}${inviteSuffix}.`,
                        status: 'sold',
                      },
                    })
                    totalDelivered += alreadyDelivered + localDelivered + remainingNeeded
                  } else {
                    if (!existingRemoteOrderId) {
                      try {
                        await db.adminNotification.create({
                          data: {
                            connectionId: item.connectionId || item.variant?.connectionId || null,
                            type: 'stock_status',
                            title: `Đơn Muse VIP #${order.code} chờ xử lý OTP`,
                            message: `Khách ${order.email} vừa thanh toán ${item.variantName}. Đơn nguồn #${remoteNum} (${remoteOrderId}) đang chờ xác thực OTP.`,
                            link: '/admin/orders',
                          },
                        })
                      } catch {}
                    }
                    totalDelivered += alreadyDelivered + localDelivered
                  }
                } else {
                  await db.serial.create({
                    data: {
                      variantId: item.variantId,
                      orderItemId: item.id,
                      content: `Đơn #${remoteNum} đã hoàn tất kích hoạt cho Gmail ${order.email}.`,
                      status: 'sold',
                    },
                  })
                  totalDelivered += alreadyDelivered + localDelivered + remainingNeeded
                }
              } else {
                // Service order queued / awaiting Gmail OTP on AccGiaRe
                if (!existingRemoteOrderId) {
                  try {
                    await db.adminNotification.create({
                      data: {
                        connectionId: item.connectionId || item.variant?.connectionId || null,
                        type: 'stock_status',
                        title: `Đơn Muse VIP #${order.code} chờ xử lý OTP`,
                        message: `Khách ${order.email} vừa thanh toán ${item.variantName}. Đơn nguồn #${remoteNum} (${remoteOrderId}) đang chờ xác thực OTP/hoàn tất.`,
                        link: '/admin/orders',
                      },
                    })
                  } catch {
                    // non-fatal notification error
                  }
                }
                totalDelivered += alreadyDelivered + localDelivered
              }
            } else {
              const noteMsg = apiRes.isInsufficientBalance
                ? `[NGOẠI LỆ VÍ ACCGIARE]: Số dư ví CTV không đủ (${apiRes.error}). Vui lòng nạp thêm vào accgiare.id.vn và bấm Giao Lại đơn.`
                : `[NGOẠI LỆ NGUỒN ACCGIARE]: API báo lỗi "${apiRes.error || 'Đặt hàng thất bại'}".`

              await updateOrderNote(db, orderId, order.note, noteMsg)
              totalDelivered += alreadyDelivered + localDelivered
            }
          } catch (accgiareErr) {
            const msg = accgiareErr instanceof Error ? accgiareErr.message : 'AccGiaRe API Exception'
            console.error('[Fulfillment AccGiaRe Exception]', msg)
            totalDelivered += alreadyDelivered + localDelivered
          }
        } else {
          totalDelivered += alreadyDelivered + localDelivered
        }
      } else {
        totalDelivered += alreadyDelivered + localDelivered
      }
    } else {
      // Non-serial service items or already delivered items
      totalDelivered += item.quantity
    }
  }

  const fullyFulfilled = totalDelivered >= totalNeeded
  const newStatus: OrderStatus = fullyFulfilled ? 'paid' : 'processing'

  await db.order.update({
    where: { id: orderId },
    data: { status: newStatus },
  })

  return {
    success: true,
    fullyFulfilled,
    status: newStatus,
    deliveredSerials: totalDelivered,
    neededSerials: totalNeeded,
  }
}

/**
 * Handles serial lifecycle when an order is cancelled or refunded.
 * INVARIANT: Disclosed serials (from paid, refunded, or processing orders) must NEVER return to sellable inventory!
 */
export async function releaseOrderSerials(
  orderId: string,
  forceRevoke = false,
  txClient?: Prisma.TransactionClient
): Promise<{ releasedCount: number; revokedCount: number }> {
  const db = txClient || prisma

  const currentOrder = await db.order.findUnique({
    where: { id: orderId },
    select: { status: true },
  })

  const serials = await db.serial.findMany({
    where: {
      orderItem: { orderId },
    },
  })

  if (serials.length === 0) {
    return { releasedCount: 0, revokedCount: 0 }
  }

  const serialIds = serials.map((s) => s.id)

  // INVARIANT: An order that is or was paid, refunded, or processing (partially delivered),
  // or where any serial was marked delivered, must NEVER return serials to available pool!
  const shouldRevoke =
    forceRevoke ||
    currentOrder?.status === 'paid' ||
    currentOrder?.status === 'refunded' ||
    currentOrder?.status === 'processing' ||
    serials.some((s) => s.status === 'delivered')

  if (shouldRevoke) {
    // Quarantine/revoke already assigned/disclosed credentials so they are never resold
    await db.serial.updateMany({
      where: { id: { in: serialIds } },
      data: {
        status: 'revoked',
        // Preserve orderItemId for audit history
      },
    })
    return { releasedCount: 0, revokedCount: serials.length }
  } else {
    // Order was strictly pending/unpaid and serials were never revealed to customer
    await db.serial.updateMany({
      where: { id: { in: serialIds } },
      data: {
        status: 'available',
        orderItemId: null,
      },
    })
    return { releasedCount: serials.length, revokedCount: 0 }
  }
}

/**
 * Tra cứu và đồng bộ tiến độ nạp Token Muse AI từ API nguồn (AccGiaRe Affiliate hoặc ShopTool)
 * và tự động gửi thông báo trạng thái về Telegram khi hoàn tất hoặc lỗi.
 */
export async function syncBuffFulfillmentsForOrder(orderId: string): Promise<void> {
  try {
    const buffItems = await prisma.buffFulfillment.findMany({
      where: {
        orderId,
        status: { in: ['submitting', 'processing'] },
      },
      include: {
        orderItem: {
          include: {
            order: {
              select: {
                id: true,
                code: true,
                email: true,
                totalCents: true,
              },
            },
          },
        },
      },
    })
    if (buffItems.length === 0) return

    const autoItems = buffItems.filter((it) => it.usedMethod !== 'manual_queue')
    if (autoItems.length === 0) return

    const { notifyTelegramAutoBuffStatus } = await import('./buff-notify')
    const { getBuffStatsForDate, getVietnamDateKey } = await import('./buff-stats')

    const accgiareItems = autoItems.filter((it) => it.usedMethod === 'accgiare_auto')
    const shopToolItems = autoItems.filter((it) => it.usedMethod !== 'accgiare_auto')

    if (accgiareItems.length > 0) {
      const { getAccgiareActiveConnection, getAccgiareOrderStatus } = await import('./accgiare-affiliate')
      const { config: accgiareConfig } = await getAccgiareActiveConnection()

      if (accgiareConfig) {
        for (const item of accgiareItems) {
          if (!item.providerOrderCode) continue
          try {
            const res = await getAccgiareOrderStatus(accgiareConfig, item.providerOrderCode)
            if (!res.success) continue

            const st = String(res.status || '').toLowerCase()
            const completedAmount = res.completedB ?? item.completedB ?? 0
            const ord = item.orderItem?.order

            if (st === 'delivered' || st === 'completed' || st === 'succeeded' || st === 'done') {
              await prisma.buffFulfillment.update({
                where: { id: item.id },
                data: {
                  status: 'succeeded',
                  completedB: res.completedB ?? item.tokenAmountB,
                  lastCheckedAt: new Date(),
                },
              })

              if (ord) {
                const stats = await getBuffStatsForDate(getVietnamDateKey()).catch(() => undefined)
                await notifyTelegramAutoBuffStatus({
                  orderId: ord.id,
                  orderCode: ord.code,
                  email: ord.email,
                  totalCents: ord.totalCents,
                  inviteCode: item.inviteCode,
                  tokenAmountB: item.tokenAmountB,
                  providerOrderCode: res.orderNumber ? String(res.orderNumber) : item.providerOrderCode,
                  providerLabel: 'AccGiaRe API',
                  status: 'succeeded',
                  stats,
                }).catch(() => {})
              }
            } else if (st === 'failed' || st === 'cancelled' || st === 'canceled' || st === 'refunded') {
              const errMsg = res.error || `API nguồn báo trạng thái: ${st}`
              await prisma.buffFulfillment.update({
                where: { id: item.id },
                data: {
                  status: 'failed',
                  errorMessage: errMsg,
                  lastCheckedAt: new Date(),
                },
              })

              if (ord) {
                await notifyTelegramAutoBuffStatus({
                  orderId: ord.id,
                  orderCode: ord.code,
                  email: ord.email,
                  totalCents: ord.totalCents,
                  inviteCode: item.inviteCode,
                  tokenAmountB: item.tokenAmountB,
                  providerOrderCode: item.providerOrderCode,
                  providerLabel: 'AccGiaRe API',
                  status: 'failed',
                  errorMessage: errMsg,
                }).catch(() => {})
              }
            } else if (completedAmount !== item.completedB) {
              await prisma.buffFulfillment.update({
                where: { id: item.id },
                data: {
                  completedB: completedAmount,
                  lastCheckedAt: new Date(),
                },
              })
            }
          } catch (err) {
            console.error('[syncBuffFulfillmentsForOrder AccGiaRe Exception]', err)
          }
        }
      }
    }

    if (shopToolItems.length > 0) {
      const { getShopToolActiveConnection, getShopToolBuffStatus } = await import('./shoptool')
      const { config: shopToolConfig } = await getShopToolActiveConnection()
      if (!shopToolConfig) return

      for (const item of shopToolItems) {
        if (!item.providerOrderCode) continue

        try {
          const res = await getShopToolBuffStatus(shopToolConfig, item.providerOrderCode)
          if (res.success && res.data) {
            const st = String(res.data.status || res.data.order?.status || '').toLowerCase()
            const completedAmount = Number(res.data.completed_quantity ?? res.data.completed ?? item.tokenAmountB)
            const ord = item.orderItem?.order

            if (st === 'completed' || st === 'success' || st === 'done') {
              await prisma.buffFulfillment.update({
                where: { id: item.id },
                data: {
                  status: 'succeeded',
                  completedB: completedAmount || item.tokenAmountB,
                  lastCheckedAt: new Date(),
                },
              })

              if (ord) {
                const stats = await getBuffStatsForDate(getVietnamDateKey()).catch(() => undefined)
                await notifyTelegramAutoBuffStatus({
                  orderId: ord.id,
                  orderCode: ord.code,
                  email: ord.email,
                  totalCents: ord.totalCents,
                  inviteCode: item.inviteCode,
                  tokenAmountB: item.tokenAmountB,
                  providerOrderCode: item.providerOrderCode,
                  providerLabel: 'ShopTool API',
                  status: 'succeeded',
                  stats,
                }).catch(() => {})
              }
            } else if (st === 'failed' || st === 'cancelled' || st === 'canceled') {
              const errMsg = res.data.error || res.data.message || 'Đại lý báo thất bại'
              await prisma.buffFulfillment.update({
                where: { id: item.id },
                data: {
                  status: 'failed',
                  errorMessage: errMsg,
                  lastCheckedAt: new Date(),
                },
              })

              if (ord) {
                await notifyTelegramAutoBuffStatus({
                  orderId: ord.id,
                  orderCode: ord.code,
                  email: ord.email,
                  totalCents: ord.totalCents,
                  inviteCode: item.inviteCode,
                  tokenAmountB: item.tokenAmountB,
                  providerOrderCode: item.providerOrderCode,
                  providerLabel: 'ShopTool API',
                  status: 'failed',
                  errorMessage: errMsg,
                }).catch(() => {})
              }
            } else {
              await prisma.buffFulfillment.update({
                where: { id: item.id },
                data: {
                  completedB: completedAmount || item.completedB,
                  lastCheckedAt: new Date(),
                },
              })
            }
          }
        } catch (err) {
          console.error('[syncBuffFulfillmentsForOrder Exception]', err)
        }
      }
    }
  } catch (err) {
    console.error('[syncBuffFulfillmentsForOrder Outer Exception]', err)
  }
}
