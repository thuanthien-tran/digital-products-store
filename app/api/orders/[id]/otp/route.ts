import { NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { verifyOrderAccess } from "@/lib/order-auth"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"
import { getTelegramConfig } from "@/lib/telegram-config"
import { getAccgiareActiveConnection, postAccgiareRegOtpAction } from "@/lib/accgiare-affiliate"
import { getMuseRegJobByOrderId, updateMuseRegJob } from "@/lib/muse-reg-job"

export const dynamic = "force-dynamic"

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const ip = getClientIp(req)
    const rate = checkRateLimit(`order_otp:${ip}:${id}`, 12, 60 * 1000)
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Bạn thao tác OTP quá nhanh. Vui lòng đợi 1 phút rồi thử lại." },
        { status: 429 }
      )
    }

    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        items: {
          select: {
            productName: true,
            variantName: true,
          },
        },
      },
    })

    if (!order) {
      return NextResponse.json({ error: "Không tìm thấy đơn hàng." }, { status: 404 })
    }

    const authResult = await verifyOrderAccess(req, {
      orderId: order.id,
      accessToken: order.accessToken,
    })
    if (!authResult.authorized) {
      return NextResponse.json(
        { error: "Không có quyền gửi OTP cho đơn hàng này. Vui lòng mở đúng link đơn hàng." },
        { status: 401 }
      )
    }

    if (order.status === "cancelled" || order.status === "refunded") {
      return NextResponse.json(
        { error: "Đơn hàng đã hủy hoặc hoàn tiền, không thể gửi OTP." },
        { status: 400 }
      )
    }

    const body = await req.json().catch(() => null)
    const action =
      body?.action === "resend"
        ? "resend"
        : body?.action === "cancel"
        ? "cancel"
        : "submit"
    const museJob = await getMuseRegJobByOrderId(order.id)
    const accgiareMatch = (order.note || "").match(/\[ACCGIARE_ORDER:[^:]+:([^|\]]+)\|#([^\]]+)\]/)
    const regMatch = (order.note || "").match(/\[ACCGIARE_REG:([^\]]+)\]/)
    const remoteOrderId = accgiareMatch?.[1]?.trim() || ""
    const regLookupId = regMatch?.[1]?.trim() || remoteOrderId
    const remoteNum = accgiareMatch?.[2]?.trim() || ""
    const remoteRef = remoteOrderId ? `#${remoteNum} (${remoteOrderId})` : "Chưa có mã nguồn"

    if (action === "cancel") {
      if (museJob && !["completed", "cancelled"].includes(museJob.status)) {
        await updateMuseRegJob(museJob.id, {
          status: "cancelled",
          step: "cancelled",
          errorMessage: "Khách hàng đã hủy phiên nhập OTP.",
        })
      }
      if (order.totalCents === 0 && order.status !== "cancelled") {
        await prisma.order.update({
          where: { id: order.id },
          data: { status: "cancelled" },
        })
      }
      return NextResponse.json({
        ok: true,
        action: "cancel",
        orderCancelled: order.totalCents === 0,
        message: "Đã hủy phiên tạo tài khoản.",
      })
    }

    if (action === "resend") {
      if (museJob) {
        await updateMuseRegJob(museJob.id, {
          resendRequested: true,
          otpCode: null,
          otpError: null,
          status: "waiting_otp",
          step: "waiting_otp",
        })
        return NextResponse.json({
          ok: true,
          action: "resend",
          message: "Đã gửi yêu cầu cấp lại mã OTP mới về Gmail của bạn.",
        })
      }
      if (!regLookupId) {
        return NextResponse.json(
          { error: "Đơn hàng đang được khởi tạo, vui lòng đợi vài giây rồi thử gửi lại OTP." },
          { status: 400 }
        )
      }
      const { config: accgiareConfig } = await getAccgiareActiveConnection()
      if (!accgiareConfig) {
        return NextResponse.json(
          { error: "Chưa kết nối kênh xử lý tự động. Vui lòng liên hệ Zalo hỗ trợ." },
          { status: 503 }
        )
      }

      const resendRes = await postAccgiareRegOtpAction(accgiareConfig, regLookupId, { action: "resend" })
      if (!resendRes.success) {
        return NextResponse.json(
          { error: resendRes.error || "Không thể yêu cầu gửi lại mã OTP lúc này." },
          { status: 400 }
        )
      }

      return NextResponse.json({
        ok: true,
        action: "resend",
        message: resendRes.message || "Đã gửi yêu cầu cấp lại mã OTP mới về Gmail.",
      })
    }

    const otp = typeof body?.otp === "string" ? body.otp.replace(/\D/g, "").trim() : ""
    if (!/^\d{6}$/.test(otp)) {
      return NextResponse.json(
        { error: "Vui lòng nhập đúng mã OTP gồm 6 chữ số từ Gmail." },
        { status: 400 }
      )
    }

    // Forward OTP directly to AccGiaRe /api/orders/:regLookupId/reg-otp when available;
    // if AccGiaRe returns 404 (notFound because Affiliate orderId differs from public reg token),
    // gracefully fall back to saving OTP + instant Telegram/Admin alert so the customer is never blocked.
    let forwardedToProvider = false
    let providerMessage: string | undefined
    if (museJob) {
      await updateMuseRegJob(museJob.id, {
        otpCode: otp,
        otpError: null,
        resendRequested: false,
        status: "otp_submitted",
        step: "otp_submitted",
      })
      forwardedToProvider = true
      providerMessage = "Đã tiếp nhận mã OTP, hệ thống đang hoàn tất đăng ký Muse.ai..."
    } else if (regLookupId) {
      const { config: accgiareConfig } = await getAccgiareActiveConnection()
      if (accgiareConfig) {
        const submitRes = await postAccgiareRegOtpAction(accgiareConfig, regLookupId, {
          action: "submit",
          otp_code: otp,
        })
        if (submitRes.success) {
          forwardedToProvider = true
          providerMessage = submitRes.message
        } else if (!submitRes.notFound) {
          return NextResponse.json(
            { error: submitRes.error || "Mã OTP không hợp lệ hoặc đã hết hạn. Vui lòng kiểm tra lại." },
            { status: 400 }
          )
        }
      }
    }

    const submittedAt = new Date().toISOString()
    const cleanPrevNote = (order.note || "")
      .replace(/\s*\|\s*\[MUSE_OTP:[^\]]+\]/g, "")
      .replace(/\[MUSE_OTP:[^\]]+\]\s*/g, "")
      .trim()
    const otpTag = `[MUSE_OTP:${otp}|${submittedAt}]`
    const nextNote = cleanPrevNote ? `${cleanPrevNote} | ${otpTag}` : otpTag

    await prisma.order.update({
      where: { id: order.id },
      data: { note: nextNote },
    })

    const itemSummary = order.items.map((it) => it.variantName || it.productName).join(", ")

    // Create Admin Notification
    try {
      await prisma.adminNotification.create({
        data: {
          type: "stock_status",
          title: `OTP Muse VIP #${order.code}: ${otp}`,
          message: `${forwardedToProvider ? "Đã tự động đẩy" : "Khách đã nhập"} OTP ${otp} cho ${itemSummary} (${order.email}). Đơn nguồn: ${remoteRef}.`,
          link: "/admin/orders",
        },
      })
    } catch {
      // Non-fatal
    }

    // Send Telegram alert
    try {
      const { botToken, chatId } = await getTelegramConfig()
      if (botToken && chatId) {
        const msg =
          `🔐 *${forwardedToProvider ? "ĐÃ ĐẨY TỰ ĐỘNG OTP MUSE VIP" : "KHÁCH ĐÃ NHẬP OTP MUSE VIP"}*\n\n` +
          `📦 Mã đơn: \`${order.code}\`\n` +
          `📧 Gmail: ${order.email}\n` +
          `🔑 Mã OTP: \`${otp}\`\n` +
          `🏷️ Gói: ${itemSummary}\n` +
          `🔗 Đơn nguồn: ${remoteRef}`

        await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text: msg,
            parse_mode: "Markdown",
          }),
          cache: "no-store",
        })
      }
    } catch {
      // Non-fatal
    }

    return NextResponse.json({
      ok: true,
      otp,
      submittedAt,
      forwardedToProvider,
      message: providerMessage || "Đã gửi mã OTP thành công!",
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Lỗi gửi mã OTP"
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
