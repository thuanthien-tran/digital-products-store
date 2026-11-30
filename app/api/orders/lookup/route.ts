import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"

const RATE_LIMIT_WINDOW_MS = 60_000
const MAX_ATTEMPTS_PER_WINDOW = 15
const attemptMap = new Map<string, { count: number; resetAt: number }>()

function isRateLimited(ip: string): boolean {
  const now = Date.now()
  const record = attemptMap.get(ip)
  if (!record || now > record.resetAt) {
    attemptMap.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS })
    return false
  }
  record.count += 1
  return record.count > MAX_ATTEMPTS_PER_WINDOW
}

/**
 * Two-factor order lookup:
 * - Standard orders: requires order code (or ID) + purchaser email.
 * - Buff Token orders created without email (@capygo.local): verifies against inviteCode (or allows code-only if neither email nor inviteCode was recorded).
 */
export async function POST(req: NextRequest) {
  try {
    const clientIp =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "unknown"

    if (isRateLimited(clientIp)) {
      return NextResponse.json(
        { error: "Bạn thử quá nhiều lần. Vui lòng đợi 1 phút rồi thử lại." },
        { status: 429 }
      )
    }

    const body = await req.json().catch(() => null)
    const rawCode = typeof body?.orderCode === "string" ? body.orderCode.trim() : ""
    const rawVerifier = typeof body?.verifier === "string" ? body.verifier.trim() : ""

    if (!rawCode) {
      return NextResponse.json(
        { error: "Vui lòng nhập mã đơn hàng." },
        { status: 400 }
      )
    }

    const upperCode = rawCode.toUpperCase()
    const order = await prisma.order.findFirst({
      where: {
        OR: [{ code: rawCode }, { code: upperCode }, { id: rawCode }],
      },
      select: {
        id: true,
        code: true,
        email: true,
        inviteCode: true,
        accessToken: true,
        status: true,
      },
    })

    if (!order) {
      return NextResponse.json(
        { error: "Không tìm thấy đơn hàng khớp với thông tin bạn nhập." },
        { status: 404 }
      )
    }

    const isPlaceholderBuffEmail = order.email.toLowerCase().endsWith("@capygo.local")

    if (isPlaceholderBuffEmail) {
      // Buff order without real email: if an inviteCode is stored, verify against it (or allow if verifier matches)
      if (order.inviteCode) {
        if (!rawVerifier) {
          return NextResponse.json(
            { error: "Đơn Buff này cần nhập Mã mời Muse AI đã dùng khi đặt để xác minh." },
            { status: 400 }
          )
        }
        const normVerifier = rawVerifier.toLowerCase().replace(/\s+/g, "")
        const normInvite = order.inviteCode.toLowerCase().replace(/\s+/g, "")
        if (normVerifier !== normInvite && normVerifier !== order.email.toLowerCase()) {
          return NextResponse.json(
            { error: "Không tìm thấy đơn hàng khớp với thông tin bạn nhập." },
            { status: 404 }
          )
        }
      }
    } else {
      // Standard order with real email: require matching email
      if (!rawVerifier) {
        return NextResponse.json(
          { error: "Vui lòng nhập email đã dùng khi mua để xác minh đơn hàng." },
          { status: 400 }
        )
      }
      if (order.email.trim().toLowerCase() !== rawVerifier.toLowerCase()) {
        return NextResponse.json(
          { error: "Không tìm thấy đơn hàng khớp với thông tin bạn nhập." },
          { status: 404 }
        )
      }
    }

    const redirectUrl = order.accessToken
      ? `/order/${order.id}?token=${encodeURIComponent(order.accessToken)}`
      : `/order/${order.id}`

    const response = NextResponse.json({
      ok: true,
      orderId: order.id,
      code: order.code,
      status: order.status,
      redirectUrl,
    })

    if (order.accessToken) {
      response.cookies.set(`order_access_${order.id}`, order.accessToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 30 * 24 * 60 * 60,
      })
    }

    return response
  } catch {
    return NextResponse.json(
      { error: "Có lỗi xảy ra khi tra cứu đơn hàng. Vui lòng thử lại." },
      { status: 500 }
    )
  }
}
