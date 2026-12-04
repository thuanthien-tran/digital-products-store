import { NextResponse } from "next/server"
import { verifyAdminRequest } from "@/lib/auth"
import { validateEmail } from "@/lib/validations"
import {
  ACCGIARE_BUFF_VARIANT_ID,
  createAccgiareOrder,
  getAccgiareActiveConnection,
} from "@/lib/accgiare-affiliate"
import {
  createMuseInviteLookupJob,
  getMuseRegJobById,
  getMuseRegPolicy,
  listRecentMuseInviteLookups,
  updateMuseRegJob,
} from "@/lib/muse-reg-job"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const auth = await verifyAdminRequest(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { searchParams } = new URL(req.url)
  const id = searchParams.get("id")?.trim() || ""

  if (id) {
    const job = await getMuseRegJobById(id)
    return NextResponse.json({ success: true, job })
  }

  const jobs = await listRecentMuseInviteLookups(10)
  return NextResponse.json({ success: true, jobs })
}

export async function POST(req: Request) {
  const auth = await verifyAdminRequest(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const body = await req.json().catch(() => ({}))
  const action = typeof body.action === "string" ? body.action : "start"

  if (action === "start") {
    const rawEmail = typeof body.email === "string" ? body.email.trim() : ""
    const policy = await getMuseRegPolicy()
    const check = validateEmail(rawEmail, {
      blockDisposable: policy.blockDisposableEmail,
      checkTypos: true,
    })
    if (!check.valid || !check.normalized) {
      return NextResponse.json(
        { error: check.error || "Vui lòng nhập Email/Gmail hợp lệ." },
        { status: 400 }
      )
    }
    const job = await createMuseInviteLookupJob(check.normalized)
    return NextResponse.json({ success: true, job })
  }

  const jobId = typeof body.jobId === "string" ? body.jobId.trim() : ""
  if (!jobId) {
    return NextResponse.json({ error: "Thiếu jobId" }, { status: 400 })
  }
  const existing = await getMuseRegJobById(jobId)
  if (!existing || existing.jobType !== "lookup_invite") {
    return NextResponse.json({ error: "Không tìm thấy phiên tra cứu" }, { status: 404 })
  }

  if (action === "submit_otp") {
    const otp = typeof body.otp === "string" ? body.otp.replace(/\D/g, "").trim() : ""
    if (!/^\d{6}$/.test(otp)) {
      return NextResponse.json({ error: "Vui lòng nhập đúng 6 chữ số OTP." }, { status: 400 })
    }
    const job = await updateMuseRegJob(jobId, {
      otpCode: otp,
      otpError: null,
      resendRequested: false,
      status: "otp_submitted",
      step: "otp_submitted",
    })
    return NextResponse.json({ success: true, job })
  }

  if (action === "resend_otp") {
    const job = await updateMuseRegJob(jobId, {
      resendRequested: true,
      otpCode: null,
      otpError: null,
      status: "waiting_otp",
      step: "waiting_otp",
    })
    return NextResponse.json({ success: true, job })
  }

  if (action === "cancel") {
    const job = await updateMuseRegJob(jobId, {
      status: "cancelled",
      step: "cancelled",
      errorMessage: "Admin đã hủy phiên tra cứu.",
    })
    return NextResponse.json({ success: true, job })
  }

  if (action === "buff_30b") {
    if (!existing.inviteCode) {
      return NextResponse.json(
        { error: "Phiên này chưa có mã mời 6 ký tự để gửi lệnh Buff." },
        { status: 400 }
      )
    }
    const rawAmount = Number(body.amountB ?? 30)
    const amountB = Number.isFinite(rawAmount)
      ? Math.max(1, Math.min(31, Math.floor(rawAmount)))
      : 30

    const { config: accgiareConfig } = await getAccgiareActiveConnection()
    if (!accgiareConfig) {
      return NextResponse.json(
        { error: "Chưa cấu hình kết nối API AccGiaRe. Vui lòng nhập API Key AccGiaRe trong mục Đại lý & Kết nối." },
        { status: 400 }
      )
    }

    const clientOrderId = `ADMBUFF-${existing.id.slice(-8)}-${Date.now().toString(36).toUpperCase()}`
    const buffRes = await createAccgiareOrder(accgiareConfig, {
      variantId: ACCGIARE_BUFF_VARIANT_ID,
      quantity: amountB,
      clientOrderId,
      customerEmail: existing.email,
      inviteCode: existing.inviteCode,
      note: `Admin Buff ${amountB}B - Invite: ${existing.inviteCode}`,
    })

    if (!buffRes.success) {
      const errMsg = buffRes.isInsufficientBalance
        ? `Ví CTV AccGiaRe không đủ số dư (${buffRes.error || "Thiếu tiền"}).`
        : buffRes.error || "Gửi lệnh Buff sang AccGiaRe API thất bại."
      return NextResponse.json({ error: errMsg }, { status: 400 })
    }

    const remoteCode = buffRes.orderNumber ? String(buffRes.orderNumber) : buffRes.orderId || clientOrderId
    const costText =
      typeof buffRes.totalCostVnd === "number"
        ? ` · Chi ví: ${buffRes.totalCostVnd.toLocaleString("vi-VN")}đ`
        : ""
    const balText =
      typeof buffRes.remainingWalletBalanceVnd === "number"
        ? ` · Còn lại: ${buffRes.remainingWalletBalanceVnd.toLocaleString("vi-VN")}đ`
        : ""

    const job = await updateMuseRegJob(jobId, {
      workerLog: `✅ Đã gửi lệnh Buff ${amountB}B sang AccGiaRe (#${remoteCode}) cho mã ${existing.inviteCode}${costText}${balText}`,
    })

    return NextResponse.json({
      success: true,
      job,
      buff: {
        orderId: buffRes.orderId || null,
        orderNumber: remoteCode,
        status: buffRes.status || "processing",
        totalCostVnd: buffRes.totalCostVnd ?? null,
        remainingWalletBalanceVnd: buffRes.remainingWalletBalanceVnd ?? null,
        amountB,
      },
    })
  }

  return NextResponse.json({ error: "Hành động không hợp lệ" }, { status: 400 })
}
