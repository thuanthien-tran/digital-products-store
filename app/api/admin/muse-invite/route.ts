import { NextResponse } from "next/server"
import { verifyAdminRequest } from "@/lib/auth"
import { validateEmail } from "@/lib/validations"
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

  return NextResponse.json({ error: "Hành động không hợp lệ" }, { status: 400 })
}
