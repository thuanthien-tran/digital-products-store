import { NextRequest, NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { verifyAdminRequest } from "@/lib/auth"
import {
  getPublicPaymentAdminConfig,
  savePaymentGatewayConfig,
  type PaymentGatewayProvider,
} from "@/lib/payment-config"
import { fetchRecentTimoEmailTransactions } from "@/lib/timo-email"

export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: "Yêu cầu đăng nhập quản trị viên" }, { status: 401 })
  }

  try {
    const config = await getPublicPaymentAdminConfig()
    return NextResponse.json({ success: true, config })
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Lỗi đọc cấu hình thanh toán"
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

export async function PUT(req: NextRequest) {
  const auth = await verifyAdminRequest(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: "Yêu cầu đăng nhập quản trị viên" }, { status: 401 })
  }

  try {
    const body = await req.json()
    const activeProvider: PaymentGatewayProvider =
      body.activeProvider === "timo_email" ? "timo_email" : "sepay"

    const config = await savePaymentGatewayConfig({
      activeProvider,
      bankCode: typeof body.bankCode === "string" ? body.bankCode : "",
      accountNumber: typeof body.accountNumber === "string" ? body.accountNumber : "",
      accountName: typeof body.accountName === "string" ? body.accountName : "",
      timoGmail: typeof body.timoGmail === "string" ? body.timoGmail : "",
      timoAppPassword: typeof body.timoAppPassword === "string" ? body.timoAppPassword : "",
      timoSenderDomains:
        typeof body.timoSenderDomains === "string" ? body.timoSenderDomains : "timo.vn",
      requireAuthPass: body.requireAuthPass !== false,
    })

    try {
      revalidatePath("/admin/settings")
    } catch {}

    return NextResponse.json({
      success: true,
      message: "Đã lưu cấu hình thanh toán & đối soát.",
      config,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Lỗi lưu cấu hình thanh toán"
    return NextResponse.json({ error: msg }, { status: 400 })
  }
}

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: "Yêu cầu đăng nhập quản trị viên" }, { status: 401 })
  }

  try {
    const body = await req.json().catch(() => ({}))
    const gmail = typeof body.timoGmail === "string" ? body.timoGmail.trim() : undefined
    const appPassword =
      typeof body.timoAppPassword === "string" && body.timoAppPassword.trim()
        ? body.timoAppPassword.trim()
        : undefined
    const allowedDomains =
      typeof body.timoSenderDomains === "string" ? body.timoSenderDomains.trim() : undefined
    const requireAuthPass =
      typeof body.requireAuthPass === "boolean" ? body.requireAuthPass : undefined

    const res = await fetchRecentTimoEmailTransactions({
      gmail,
      appPassword,
      allowedDomains,
      requireAuthPass,
      bypassCache: true,
    })

    if (!res.ok) {
      return NextResponse.json(
        { error: res.error || "Không thể kết nối IMAP Gmail" },
        { status: 400 }
      )
    }

    return NextResponse.json({
      success: true,
      foundCount: res.transactions.length,
      transactions: res.transactions.slice(0, 5),
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Lỗi test đọc mail Timo"
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
