import { NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { fulfillOrder } from "@/lib/fulfillment"
import {
  getMuseRegJobById,
  MuseAccountState,
  MuseRegJobStatus,
  updateMuseRegJob,
  verifyWorkerSecret,
} from "@/lib/muse-reg-job"
import { getTelegramConfig } from "@/lib/telegram-config"

function parseRemainingInviteSlots(inviteUses: string | null): number | null {
  if (!inviteUses) return null
  const m = inviteUses.match(/(\d+)\s*\/\s*(\d+)/)
  if (!m) return null
  const used = parseInt(m[1], 10)
  const max = parseInt(m[2], 10)
  if (!Number.isFinite(used) || !Number.isFinite(max)) return null
  return Math.max(0, max - used)
}

export const dynamic = "force-dynamic"

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!verifyWorkerSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await params
  const job = await getMuseRegJobById(id)
  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 })
  }

  return NextResponse.json({ job })
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!verifyWorkerSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await params
  const existing = await getMuseRegJobById(id)
  if (!existing) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 })
  }

  const body = await req.json().catch(() => ({}))
  const status = typeof body.status === "string" ? (body.status as MuseRegJobStatus) : undefined
  const step = typeof body.step === "string" ? body.step : undefined
  const otpError = body.otpError !== undefined ? (body.otpError ? String(body.otpError) : null) : undefined
  const otpCode = body.otpCode !== undefined ? (body.otpCode ? String(body.otpCode) : null) : undefined
  const resendRequested =
    typeof body.resendRequested === "boolean" ? body.resendRequested : undefined
  const errorMessage =
    body.errorMessage !== undefined ? (body.errorMessage ? String(body.errorMessage) : null) : undefined
  const workerLog =
    body.workerLog !== undefined ? (body.workerLog ? String(body.workerLog) : null) : undefined
  const inviteCode =
    body.inviteCode !== undefined ? (body.inviteCode ? String(body.inviteCode) : null) : undefined
  const inviteUses =
    body.inviteUses !== undefined ? (body.inviteUses ? String(body.inviteUses) : null) : undefined
  const accountState: MuseAccountState | null | undefined =
    body.accountState === "created" || body.accountState === "existing"
      ? body.accountState
      : body.accountState === null
        ? null
        : undefined

  const updated = await updateMuseRegJob(id, {
    status,
    step,
    otpError,
    otpCode,
    resendRequested,
    errorMessage,
    workerLog,
    inviteCode,
    inviteUses,
    accountState,
    completedAt: status === "completed" ? new Date().toISOString() : undefined,
  })

  // When registration completes (register job only, never lookup_invite), attach delivery serial to order
  if (status === "completed" && updated && updated.jobType !== "lookup_invite") {
    try {
      const order = await prisma.order.findUnique({
        where: { id: updated.orderId },
        include: { items: { include: { serials: true } } },
      })
      if (order) {
        const targetItem = order.items[0]
        if (targetItem && targetItem.serials.length === 0) {
          await prisma.serial.create({
            data: {
              variantId: targetItem.variantId,
              orderItemId: targetItem.id,
              status: "sold",
              content: `Đã tạo tài khoản Muse chính chủ thành công cho Gmail ${updated.email}.${
                updated.inviteCode ? ` Mã mời: ${updated.inviteCode}${updated.inviteUses ? ` (${updated.inviteUses})` : ""}.` : ""
              }${
                updated.hasBuff30B ? " (Gói kèm Buff 30B — hệ thống đang tự động nạp Token)" : ""
              }`,
            },
          })
        }

        const remainingSlots = parseRemainingInviteSlots(updated.inviteUses)
        const canAutoBuff30B =
          updated.hasBuff30B &&
          Boolean(updated.inviteCode) &&
          (remainingSlots === null || remainingSlots >= 30)

        await prisma.order.update({
          where: { id: order.id },
          data: {
            status: "paid",
            ...(updated.inviteCode ? { inviteCode: updated.inviteCode } : {}),
          },
        })

        if (updated.hasBuff30B) {
          if (canAutoBuff30B && updated.inviteCode && targetItem) {
            await prisma.orderItem.update({
              where: { id: targetItem.id },
              data: {
                inviteCode: updated.inviteCode,
                tokenAmountB: targetItem.tokenAmountB ?? 30,
              },
            })
            let buffErrorMsg: string | null = null
            try {
              await fulfillOrder(order.id)
            } catch (buffErr) {
              buffErrorMsg = buffErr instanceof Error ? buffErr.message : String(buffErr)
              console.error("[Worker Muse Auto-Buff 30B Error]", buffErr)
            }

            const buffRec = await prisma.buffFulfillment.findUnique({
              where: { orderItemId: targetItem.id },
            })
            if (buffRec && (buffRec.status === "processing" || buffRec.status === "succeeded")) {
              const codeLabel = buffRec.providerOrderCode ? `#${buffRec.providerOrderCode}` : "AccGiaRe API"
              await updateMuseRegJob(updated.id, {
                workerLog: `Đã tạo acc (${updated.inviteCode}) & đẩy lệnh Buff 30B sang ${codeLabel} (${buffRec.status}).`,
              })
            } else {
              const reason =
                buffRec?.errorMessage ||
                buffErrorMsg ||
                "Chưa kết nối được API Buff 30B AccGiaRe (kiểm tra API Key / số dư ví CTV)."
              await updateMuseRegJob(updated.id, {
                status: "need_admin",
                step: "need_admin",
                errorMessage: `Đã tạo acc thành công (Mã mời: ${updated.inviteCode}), nhưng đẩy lệnh Buff 30B thất bại: ${reason}`,
                workerLog: `Auto-Buff 30B failed: ${reason}`,
              })
            }
          } else {
            await updateMuseRegJob(updated.id, {
              status: "need_admin",
              step: "need_admin",
              errorMessage: !updated.inviteCode
                ? "Đã tạo acc thành công nhưng không đọc được mã mời để Buff 30B tự động."
                : `Lượt mời còn lại (${updated.inviteUses}) không đủ 30 lượt để Buff 30B tự động.`,
            })
          }
        }
      }
    } catch (err) {
      console.error("[Worker Muse Complete Order Update Error]", err)
    }
  }

  // If job was cancelled (e.g., 5m OTP timeout) and order was free (0đ), mark order cancelled too
  if (status === "cancelled" && updated) {
    try {
      const order = await prisma.order.findUnique({ where: { id: updated.orderId } })
      if (order && order.totalCents === 0 && order.status !== "cancelled") {
        await prisma.order.update({
          where: { id: order.id },
          data: { status: "cancelled" },
        })
      }
    } catch {}
  }

  // Notify Admin via Telegram if register job needs manual intervention or failed
  if ((status === "need_admin" || status === "failed") && updated && updated.jobType !== "lookup_invite") {
    try {
      const tg = await getTelegramConfig()
      if (tg?.botToken && tg?.chatId) {
        const msg =
          `⚠️ <b>[MUSE WORKER] CẦN HỖ TRỢ ĐƠN #${updated.orderCode}</b>\n` +
          `📧 Gmail: <code>${updated.email}</code>\n` +
          `📌 Bước: ${updated.step}\n` +
          `❗ Lý do: ${updated.errorMessage || "Cần Admin kiểm tra thủ công"}`
        await fetch(`https://api.telegram.org/bot${tg.botToken}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: tg.chatId, text: msg, parse_mode: "HTML" }),
        }).catch(() => {})
      }
    } catch {}
  }

  return NextResponse.json({ ok: true, job: updated })
}
