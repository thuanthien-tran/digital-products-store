import { NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { verifyOrderAccess } from "@/lib/order-auth"
import { cancelIfExpired, ORDER_EXPIRY_MS } from "@/lib/order-expiry"
import { reconcileOrderPayment } from "@/lib/payment-reconcile"
import { extractBuffDoneNote } from "@/lib/buff-stats"

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        payments: true,
        items: {
          include: {
            product: { select: { name: true, serviceInstructions: true } },
            variant: { select: { name: true } },
            buffFulfillment: true,
            serials: { select: { content: true } },
          },
        },
      },
    })

    if (!order) {
      return NextResponse.json({ error: "Không tìm thấy đơn hàng" }, { status: 404 })
    }

    let totalPaid = order.payments.reduce((sum, p) => sum + p.amount, 0)
    let remainingCents = Math.max(0, order.totalCents - totalPaid)

    // Active Proactive Payment Reconciliation (Timo Email or SePay):
    // Always check incoming payment BEFORE auto-cancelling on expiry so a customer who paid
    // right before the deadline is never falsely marked cancelled.
    let currentStatus = order.status
    let currentItems = order.items
    let isExpired = false
    if (currentStatus === "pending" || currentStatus === "partially_paid") {
      try {
        const reconcileRes = await reconcileOrderPayment(order.id)
        if (reconcileRes.matched) {
          currentStatus = reconcileRes.orderStatus
          // Refresh order and items from DB
          const refreshed = await prisma.order.findUnique({
            where: { id: order.id },
            include: {
              payments: true,
              items: {
                include: {
                  product: { select: { name: true, serviceInstructions: true } },
                  variant: { select: { name: true } },
                  buffFulfillment: true,
                  serials: { select: { content: true } },
                },
              },
            },
          })
          if (refreshed) {
            currentItems = refreshed.items
            totalPaid = refreshed.payments.reduce((sum, p) => sum + p.amount, 0)
            remainingCents = Math.max(0, refreshed.totalCents - totalPaid)
          }
        }
      } catch {
        // Fallback silently if payment channel is momentarily unreachable
      }
    }

    // 30-minute payment timeout check: auto-cancel unpaid pending order only if no payment matched
    if (currentStatus === "pending" && totalPaid === 0) {
      isExpired = await cancelIfExpired(order.id, order.createdAt, currentStatus, totalPaid)
      if (isExpired) {
        currentStatus = "cancelled"
      }
    }

    // Determine if requester has verified authorization to read serial credentials
    const authResult = await verifyOrderAccess(req, {
      orderId: order.id,
      accessToken: order.accessToken,
    })
    const hasOrderAccess = authResult.authorized

    // Self-healing: require a real positive payment before auto-fulfilling (never trigger on 0đ / unpaid orders)
    if (
      !isExpired &&
      (currentStatus === "pending" || currentStatus === "processing") &&
      order.totalCents > 0 &&
      totalPaid >= order.totalCents
    ) {
      try {
        const { fulfillOrder, syncBuffFulfillmentsForOrder } = await import("@/lib/fulfillment")
        const fRes = await fulfillOrder(order.id)
        await syncBuffFulfillmentsForOrder(order.id)
        if (fRes.status) {
          currentStatus = fRes.status
          // Re-fetch fresh serials & buff fulfillment
          const refreshed = await prisma.order.findUnique({
            where: { id: order.id },
            include: {
              items: {
                include: {
                  product: { select: { name: true, serviceInstructions: true } },
                  variant: { select: { name: true } },
                  buffFulfillment: true,
                  serials: { select: { content: true } },
                },
              },
            },
          })
          if (refreshed) {
            currentItems = refreshed.items
          }
        }
      } catch (fErr) {
        console.error("[Auto-Fulfillment on Status Poll Error]:", fErr)
      }
    } else if (currentStatus === "paid" && totalPaid >= order.totalCents && order.totalCents > 0) {
      const hasActiveBuff = currentItems.some(
        (it) => it.buffFulfillment && (it.buffFulfillment.status === "submitting" || it.buffFulfillment.status === "processing")
      )
      const hasPendingAccgiareService =
        Boolean(order.note?.includes("[ACCGIARE_ORDER:")) &&
        currentItems.some((it) => it.serials.length < it.quantity)

      if (hasActiveBuff || hasPendingAccgiareService) {
        try {
          const { fulfillOrder, syncBuffFulfillmentsForOrder } = await import("@/lib/fulfillment")
          if (hasPendingAccgiareService) {
            await fulfillOrder(order.id)
          }
          if (hasActiveBuff) {
            await syncBuffFulfillmentsForOrder(order.id)
          }
          const refreshed = await prisma.order.findUnique({
            where: { id: order.id },
            include: {
              items: {
                include: {
                  product: { select: { name: true, serviceInstructions: true } },
                  variant: { select: { name: true } },
                  buffFulfillment: true,
                  serials: { select: { content: true } },
                },
              },
            },
          })
          if (refreshed) {
            currentItems = refreshed.items
          }
        } catch {}
      }
    }

    const expiresAt = new Date(new Date(order.createdAt).getTime() + ORDER_EXPIRY_MS).toISOString()

    const otpMatch = (order.note || "").match(/\[MUSE_OTP:(\d{6})\|([^\]]+)\]/)
    const submittedOtp = hasOrderAccess && otpMatch ? otpMatch[1] : null
    const accgiareTagMatch = (order.note || "").match(/\[ACCGIARE_ORDER:[^:]+:([^|\]]+)/)
    const regTagMatch = (order.note || "").match(/\[ACCGIARE_REG:([^\]]+)\]/)
    const remoteOrderId = regTagMatch?.[1]?.trim() || accgiareTagMatch?.[1]?.trim() || ""
    const isMuseVipOrder =
      Boolean(order.note?.includes("[MUSE_VIP]")) ||
      currentItems.some((it) => /chính chủ/i.test(`${it.product.name} ${it.variant.name}`))
    const hasPendingMuseDelivery =
      isMuseVipOrder && currentItems.some((it) => it.serials.length < it.quantity)

    let museRegJob: Record<string, unknown> | null = null
    if (hasOrderAccess && hasPendingMuseDelivery && remoteOrderId) {
      try {
        const { getAccgiareActiveConnection, getAccgiareRegStatus } = await import("@/lib/accgiare-affiliate")
        const { config: accgiareConfig } = await getAccgiareActiveConnection()
        if (accgiareConfig) {
          const regRes = await getAccgiareRegStatus(accgiareConfig, remoteOrderId)
          if (regRes.success && regRes.job) {
            museRegJob = {
              status: regRes.job.status || "",
              step: regRes.job.step ?? 0,
              otp_submitted: Boolean(regRes.job.otp_submitted),
              otp_error: regRes.job.otp_error || "",
              error_message: regRes.job.error_message || "",
              queue_position: regRes.job.queue_position ?? 0,
              pending_ahead: regRes.job.pending_ahead ?? 0,
              resend_pending: Boolean(regRes.job.resend_pending),
            }
          }
        }
      } catch {
        // Non-fatal reg-status probe
      }
    }

    const response = NextResponse.json({
      id: order.id,
      code: order.code,
      status: currentStatus,
      createdAt: order.createdAt.toISOString(),
      expiresAt,
      isExpired,
      totalCents: order.totalCents,
      totalPaid,
      remainingCents,
      submittedOtp,
      museRegJob,
      items: currentItems.map((item) => {
        const serialContents = item.serials.map((s) => s.content)
        // INVARIANT: Reveal serials only if order is paid AND requester is verified owner or admin
        const isPaid = currentStatus === "paid"
        const buff = item.buffFulfillment
        return {
          productName: item.product.name,
          variantName: item.variant.name,
          priceCents: item.priceCents,
          quantity: item.quantity,
          tokenAmountB: item.tokenAmountB ?? null,
          inviteCode: hasOrderAccess ? item.inviteCode : (item.inviteCode ? `${item.inviteCode.slice(0, 2)}***` : null),
          buffFulfillment: buff ? {
            status: buff.status,
            usedMethod: buff.usedMethod,
            tokenAmountB: buff.tokenAmountB,
            completedB: buff.completedB,
            providerOrderCode: buff.providerOrderCode,
            inviteCode: hasOrderAccess ? buff.inviteCode : `${buff.inviteCode.slice(0, 2)}***`,
            errorMessage: buff.errorMessage,
            buffNote: extractBuffDoneNote(order.note),
          } : null,
          serials: isPaid && hasOrderAccess ? serialContents : [],
          serial: isPaid && hasOrderAccess ? serialContents.join("\n") || null : null,
          serviceInstructions: item.product.serviceInstructions,
        }
      }),
    })

    // Never cache order status responses
    response.headers.set("Cache-Control", "private, no-store, max-age=0, must-revalidate")
    return response
  } catch (err) {
    console.error("Order status check error:", err)
    return NextResponse.json({ error: "Lỗi hệ thống khi kiểm tra trạng thái" }, { status: 500 })
  }
}
