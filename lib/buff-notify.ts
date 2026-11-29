import { prisma } from "./db"
import type { BuffSummaryStats } from "./buff-stats"
import { formatVnDateLabel } from "./buff-stats"
import { getTelegramConfig } from "./telegram-config"

export interface BuffOrderAlertPayload {
  orderId: string
  orderCode: string
  email: string
  totalCents: number
  inviteCode: string
  tokenAmountB: number
}

export interface AutoBuffStatusAlertPayload {
  orderId: string
  orderCode: string
  email?: string
  totalCents: number
  inviteCode: string
  tokenAmountB: number
  providerOrderCode?: string | null
  providerCostVnd?: number | null
  remainingWalletVnd?: number | null
  providerLabel?: string
  status: "processing" | "succeeded" | "failed"
  errorMessage?: string | null
  stats?: BuffSummaryStats
}

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)}đ`
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 5000): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal, cache: "no-store" })
  } finally {
    clearTimeout(timer)
  }
}

export async function sendTelegramBuffOrderMessage(
  botToken: string,
  chatId: string,
  payload: BuffOrderAlertPayload
): Promise<{ ok: boolean; error?: string }> {
  const { orderCode, email, totalCents, inviteCode, tokenAmountB } = payload
  const isPlaceholderEmail = !email || email.endsWith("@capygo.local")
  const emailLine = isPlaceholderEmail ? "" : `📧 Email KH: ${escapeHtml(email)}\n`
  const tgMsg =
    `🚀 <b>ĐƠN BUFF TOKEN MUSE ĐÃ THANH TOÁN</b>\n\n` +
    `🔑 Mã mời: <code>${escapeHtml(inviteCode)}</code>\n` +
    `⚡ Số lượng: <b>${tokenAmountB}B Token</b>\n` +
    `📦 Mã đơn: <code>${escapeHtml(orderCode)}</code>\n` +
    `💰 Đã nhận: <b>${escapeHtml(formatVnd(totalCents))}</b>\n` +
    `${emailLine}\n` +
    `💡 Xong bấm nút dưới hoặc gõ:\n<code>/done ${escapeHtml(orderCode)} Đã buff đủ ${tokenAmountB}B</code>`

  try {
    const tgRes = await fetchWithTimeout(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: tgMsg,
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: `📋 Copy Mã mời (${inviteCode})`,
                copy_text: { text: inviteCode },
              },
              {
                text: `📋 Copy Mã đơn`,
                copy_text: { text: orderCode },
              },
            ],
            [
              {
                text: `✅ Đã Buff xong (${tokenAmountB}B)`,
                callback_data: `buff_done:${orderCode}`,
              },
              {
                text: `📝 Xong + Ghi chú`,
                callback_data: `buff_ask_note:${orderCode}`,
              },
            ],
          ],
        },
      }),
    })

    if (!tgRes.ok) {
      const errText = await tgRes.text()
      console.error("[BuffNotify Telegram HTTP Error]:", tgRes.status, errText)
      return { ok: false, error: errText }
    }
    return { ok: true }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Telegram send error"
    console.error("[BuffNotify Telegram Error]:", msg)
    return { ok: false, error: msg }
  }
}

/**
 * Dispatches multi-channel instant notifications when a Buff Token Muse order is paid.
 * Tracks telegramSent independently inside AdminNotification.metadata so failed/unawaited runs retry cleanly.
 */
export async function notifyAdminNewBuffOrder(payload: BuffOrderAlertPayload): Promise<void> {
  const { orderId, orderCode, email, totalCents, inviteCode, tokenAmountB } = payload
  const title = `🚀 Đơn Buff ${tokenAmountB}B mới · Mã mời: ${inviteCode}`
  const summaryText = `Đơn #${orderCode} đã thanh toán ${formatVnd(totalCents)} · Mã mời: ${inviteCode} · Số lượng: ${tokenAmountB}B Token`

  let notifId: string | null = null
  let existingMeta: Record<string, unknown> = {}
  let isFirstNotification = true

  try {
    const marker = `"orderId":"${orderId}"`
    const existing = await prisma.adminNotification.findFirst({
      where: {
        type: "buff_order_paid",
        metadata: { contains: marker },
      },
    })

    if (!existing) {
      const created = await prisma.adminNotification.create({
        data: {
          type: "buff_order_paid",
          title,
          message: summaryText,
          metadata: JSON.stringify({
            orderId,
            orderCode,
            inviteCode,
            tokenAmountB,
            totalCents,
            email,
            telegramSent: false,
          }),
          link: "/admin/orders",
        },
      })
      notifId = created.id
      existingMeta = { orderId, orderCode, inviteCode, tokenAmountB, totalCents, email, telegramSent: false }
    } else {
      notifId = existing.id
      isFirstNotification = false
      try {
        existingMeta = existing.metadata ? JSON.parse(existing.metadata) : {}
      } catch {
        existingMeta = { orderId, orderCode, inviteCode, tokenAmountB, totalCents, email }
      }
      if (existingMeta.telegramSent === true) {
        return
      }
    }
  } catch (err) {
    console.error("[BuffNotify AdminNotification Error]:", err)
  }

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/+$/, "")
  const adminOrdersUrl = appUrl ? `${appUrl}/admin/orders` : "/admin/orders"

  // Send Telegram alert (awaited so serverless runtimes never kill it before completion)
  const tgConfig = await getTelegramConfig()
  let telegramSent = false
  let telegramError: string | null = null

  if (tgConfig.botToken && tgConfig.chatId) {
    const tgSend = await sendTelegramBuffOrderMessage(tgConfig.botToken, tgConfig.chatId, payload)
    telegramSent = tgSend.ok
    telegramError = tgSend.error || null
  } else {
    telegramError = "Chưa cấu hình Telegram Bot Token hoặc Chat ID"
    console.warn("[BuffNotify] Skipped Telegram alert:", telegramError)
  }

  if (notifId) {
    try {
      await prisma.adminNotification.update({
        where: { id: notifId },
        data: {
          metadata: JSON.stringify({
            ...existingMeta,
            telegramSent,
            ...(telegramError ? { telegramError } : {}),
          }),
        },
      })
    } catch {}
  }

  // Only fire Resend email and generic webhook on the first notification
  if (!isFirstNotification) return

  const resendApiKey = (process.env.RESEND_API_KEY || "").trim()
  const adminEmail = (process.env.ADMIN_NOTIFY_EMAIL || "").trim()
  const fromEmail = (process.env.RESEND_FROM_EMAIL || "CAPYGO <onboarding@resend.dev>").trim()

  if (resendApiKey && adminEmail) {
    try {
      const html = `
        <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:20px;background:#141416;color:#f4f4f5;border-radius:12px;border:1px solid #27272a">
          <h2 style="margin:0 0 12px;color:#e6a66f;font-size:18px;">Đơn Buff Token Muse AI đã thanh toán</h2>
          <p style="margin:0 0 16px;color:#a1a1aa;font-size:14px;">Khách hàng vừa thanh toán thành công. Bạn có thể bắt đầu buff ngay với thông tin dưới đây:</p>
          <div style="background:#1c1c20;border:1px solid #2e2e34;border-radius:10px;padding:14px;margin-bottom:16px;">
            <p style="margin:6px 0;font-size:14px;"><strong>Mã mời (Invite Code):</strong> <code style="background:#27272a;padding:3px 8px;border-radius:6px;color:#e6a66f;font-size:16px;letter-spacing:1px;">${escapeHtml(inviteCode)}</code></p>
            <p style="margin:6px 0;font-size:14px;"><strong>Số lượng cần buff:</strong> <strong style="color:#4ade80;font-size:16px;">${tokenAmountB}B Token</strong></p>
            <p style="margin:6px 0;font-size:13px;color:#d4d4d8;"><strong>Mã đơn:</strong> #${escapeHtml(orderCode)}</p>
            <p style="margin:6px 0;font-size:13px;color:#d4d4d8;"><strong>Số tiền đã nhận:</strong> ${escapeHtml(formatVnd(totalCents))}</p>
          </div>
          <a href="${escapeHtml(adminOrdersUrl)}" style="display:inline-block;background:#e6a66f;color:#141416;font-weight:700;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px;">Mở trang Quản lý Đơn hàng</a>
        </div>
      `
      const emailRes = await fetchWithTimeout("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [adminEmail],
          subject: `[CAPYGO] Buff ${tokenAmountB}B · Mã mời ${inviteCode} (#${orderCode})`,
          html,
        }),
      })
      if (!emailRes.ok) {
        console.error("[BuffNotify Resend HTTP Error]:", emailRes.status, await emailRes.text())
      }
    } catch (err) {
      console.error("[BuffNotify Resend Email Error]:", err)
    }
  }

  const webhookUrl = (process.env.ADMIN_BUFF_WEBHOOK_URL || "").trim()
  if (webhookUrl && webhookUrl.startsWith("https://")) {
    try {
      await fetchWithTimeout(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event: "buff_order_paid",
          title,
          content: summaryText,
          orderId,
          orderCode,
          inviteCode,
          tokenAmountB,
          totalCents,
          email,
          adminOrdersUrl,
        }),
      })
    } catch (err) {
      console.error("[BuffNotify Webhook Error]:", err)
    }
  }
}

export function buildDailyBuffSummaryHtml(stats: BuffSummaryStats): string {
  const dateLabel = formatVnDateLabel(stats.dateKey)
  const listPreview =
    stats.dayCompletedList.length > 0
      ? `\n\n📋 <b>Chi tiết đơn đã xong (${stats.dayCompletedList.length}):</b>\n` +
        stats.dayCompletedList
          .slice(0, 10)
          .map(
            (it, idx) =>
              `${idx + 1}. <code>#${escapeHtml(it.orderCode)}</code> · <code>${escapeHtml(it.inviteCode)}</code> · <b>${it.tokensB}B</b> · ${escapeHtml(formatVnd(it.totalCents))}${
                it.note ? ` <i>(${escapeHtml(it.note)})</i>` : ""
              }`
          )
          .join("\n") +
        (stats.dayCompletedList.length > 10
          ? `\n<i>...và ${stats.dayCompletedList.length - 10} đơn khác</i>`
          : "")
      : ""

  return (
    `📊 <b>TỔNG KẾT BUFF TOKEN (${escapeHtml(dateLabel)})</b>\n\n` +
    `✅ Tổng đơn đã buff xong: <b>${stats.dayCompletedOrders} đơn</b>\n` +
    `⏳ Đơn chờ buff: <b>${stats.dayPendingOrders} đơn</b>\n` +
    `⚡ Tổng Token đã buff: <b>${stats.dayTokensBuffedB}B Token</b>\n` +
    `💰 Tổng tiền thu về: <b>${escapeHtml(formatVnd(stats.dayRevenueCents))}</b>` +
    `${listPreview}\n\n` +
    `📈 <i>Lũy kế toàn bộ: ${stats.allCompletedOrders} đơn · ${stats.allTokensBuffedB}B · ${escapeHtml(formatVnd(stats.allRevenueCents))}</i>`
  )
}

export async function sendTelegramBuffCompleted(params: {
  orderCode: string
  inviteCode: string
  completedB: number
  tokenAmountB: number
  totalCents: number
  note?: string | null
  stats: BuffSummaryStats
}): Promise<{ ok: boolean; error?: string }> {
  const { botToken, chatId } = await getTelegramConfig()
  if (!botToken || !chatId) {
    return { ok: false, error: "Chưa cấu hình Telegram Bot Token hoặc Chat ID" }
  }

  const noteLine = params.note ? `\n📝 Ghi chú: <i>${escapeHtml(params.note)}</i>` : ""
  const msg =
    `✅ <b>ĐÃ HOÀN TẤT ĐƠN BUFF #${escapeHtml(params.orderCode)}</b>\n` +
    `🔑 Mã mời: <code>${escapeHtml(params.inviteCode)}</code> · <b>${params.completedB}/${params.tokenAmountB}B</b> · <b>${escapeHtml(formatVnd(params.totalCents))}</b>` +
    `${noteLine}\n\n` +
    buildDailyBuffSummaryHtml(params.stats)

  try {
    const res = await fetchWithTimeout(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: msg, parse_mode: "HTML" }),
    })
    if (!res.ok) {
      return { ok: false, error: await res.text() }
    }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Telegram error" }
  }
}

export async function sendTelegramDailySummary(stats: BuffSummaryStats): Promise<{ ok: boolean; error?: string }> {
  const { botToken, chatId } = await getTelegramConfig()
  if (!botToken || !chatId) {
    return { ok: false, error: "Chưa cấu hình Telegram Bot Token hoặc Chat ID" }
  }

  try {
    const res = await fetchWithTimeout(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: buildDailyBuffSummaryHtml(stats),
        parse_mode: "HTML",
      }),
    })
    if (!res.ok) {
      return { ok: false, error: await res.text() }
    }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Telegram error" }
  }
}

export async function sendTelegramAutoBuffStatusMessage(
  botToken: string,
  chatId: string,
  payload: AutoBuffStatusAlertPayload
): Promise<{ ok: boolean; error?: string }> {
  const {
    orderCode,
    inviteCode,
    tokenAmountB,
    totalCents,
    providerOrderCode,
    providerCostVnd,
    remainingWalletVnd,
    providerLabel = "AccGiaRe API",
    status,
    errorMessage,
    stats,
  } = payload

  let text = ""
  let replyMarkup: Record<string, unknown> | undefined

  if (status === "processing") {
    const costPart =
      typeof providerCostVnd === "number" && providerCostVnd > 0
        ? ` · Chi ví: <b>${escapeHtml(formatVnd(providerCostVnd))}</b>`
        : ""
    const walletPart =
      typeof remainingWalletVnd === "number"
        ? `\n💳 Số dư ví CTV còn lại: <b>${escapeHtml(formatVnd(remainingWalletVnd))}</b>`
        : ""
    const sourcePart = providerOrderCode
      ? `\n🆔 Mã đơn nguồn: <code>#${escapeHtml(String(providerOrderCode))}</code> (${escapeHtml(providerLabel)})`
      : `\n🔌 Nguồn xử lý: ${escapeHtml(providerLabel)}`

    text =
      `⚡ <b>[AUTO BUFF] ĐÃ GỬI LỆNH QUA API</b>\n\n` +
      `📦 Mã đơn: <code>#${escapeHtml(orderCode)}</code>\n` +
      `🔑 Mã mời: <code>${escapeHtml(inviteCode)}</code>\n` +
      `⚡ Số lượng: <b>${tokenAmountB}B Token</b>\n` +
      `💰 Khách trả: <b>${escapeHtml(formatVnd(totalCents))}</b>${costPart}` +
      `${sourcePart}${walletPart}\n\n` +
      `🤖 Trạng thái API: <i>Đang tự động bơm theo hàng chờ (không cần bơm tay).</i>`
  } else if (status === "succeeded") {
    const sourcePart = providerOrderCode
      ? ` · Nguồn: <code>#${escapeHtml(String(providerOrderCode))}</code>`
      : ""
    const statsBlock = stats ? `\n\n${buildDailyBuffSummaryHtml(stats)}` : ""
    text =
      `✅ <b>[AUTO BUFF HOÀN TẤT] #${escapeHtml(orderCode)}</b>\n` +
      `🔑 Mã mời: <code>${escapeHtml(inviteCode)}</code> · <b>${tokenAmountB}B Token</b> · <b>${escapeHtml(formatVnd(totalCents))}</b>${sourcePart}\n` +
      `🎉 Hệ thống API đã bơm xong cho khách.` +
      statsBlock
  } else {
    text =
      `⚠️ <b>[AUTO BUFF LỖI API] #${escapeHtml(orderCode)}</b>\n\n` +
      `🔑 Mã mời: <code>${escapeHtml(inviteCode)}</code>\n` +
      `⚡ Số lượng: <b>${tokenAmountB}B Token</b>\n` +
      `💰 Khách đã thanh toán: <b>${escapeHtml(formatVnd(totalCents))}</b>\n` +
      `❌ Phản hồi API: <i>${escapeHtml(errorMessage || "Không rõ nguyên nhân")}</i>\n\n` +
      `💡 Kiểm tra ví/API hoặc bấm nút dưới nếu bạn bơm bù thủ công xong:`
    replyMarkup = {
      inline_keyboard: [
        [
          { text: `📋 Copy Mã mời (${inviteCode})`, copy_text: { text: inviteCode } },
          { text: `✅ Đã xử lý tay xong`, callback_data: `buff_done:${orderCode}` },
        ],
      ],
    }
  }

  try {
    const tgRes = await fetchWithTimeout(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
    })
    if (!tgRes.ok) {
      return { ok: false, error: await tgRes.text() }
    }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Telegram error" }
  }
}

/**
 * Sends a deduplicated Telegram notification for Auto-Buff API lifecycle status:
 * processing (submitted to API), succeeded (API done), or failed (needs attention).
 */
export async function notifyTelegramAutoBuffStatus(
  payload: AutoBuffStatusAlertPayload
): Promise<void> {
  const { orderId, orderCode, inviteCode, tokenAmountB, totalCents, status, errorMessage, providerOrderCode } =
    payload
  const notifType = `buff_auto_${status}`
  const marker = `"orderId":"${orderId}"`

  const title =
    status === "processing"
      ? `⚡ Auto Buff ${tokenAmountB}B đang chạy · #${orderCode}`
      : status === "succeeded"
      ? `✅ Auto Buff ${tokenAmountB}B hoàn tất · #${orderCode}`
      : `⚠️ Auto Buff ${tokenAmountB}B lỗi API · #${orderCode}`

  const message =
    status === "processing"
      ? `Đơn #${orderCode} (${tokenAmountB}B · ${inviteCode}) đã đẩy lệnh sang API${providerOrderCode ? ` (#${providerOrderCode})` : ""}.`
      : status === "succeeded"
      ? `Đơn #${orderCode} (${tokenAmountB}B · ${inviteCode}) đã được API bơm hoàn tất.`
      : `Đơn #${orderCode} (${tokenAmountB}B · ${inviteCode}) lỗi API: ${errorMessage || "Lỗi nguồn"}.`

  let notifId: string | null = null
  let existingMeta: Record<string, unknown> = {}

  try {
    const existing = await prisma.adminNotification.findFirst({
      where: {
        type: notifType,
        metadata: { contains: marker },
      },
    })

    if (!existing) {
      const created = await prisma.adminNotification.create({
        data: {
          type: notifType,
          title,
          message,
          metadata: JSON.stringify({
            orderId,
            orderCode,
            inviteCode,
            tokenAmountB,
            totalCents,
            status,
            providerOrderCode: providerOrderCode || null,
            telegramSent: false,
          }),
          link: "/admin/orders",
        },
      })
      notifId = created.id
      existingMeta = { orderId, orderCode, status, telegramSent: false }
    } else {
      notifId = existing.id
      try {
        existingMeta = existing.metadata ? JSON.parse(existing.metadata) : {}
      } catch {
        existingMeta = { orderId, orderCode, status }
      }
      if (existingMeta.telegramSent === true) {
        return
      }
    }
  } catch (err) {
    console.error("[AutoBuffNotify AdminNotification Error]:", err)
  }

  const tgConfig = await getTelegramConfig()
  let telegramSent = false
  let telegramError: string | null = null

  if (tgConfig.botToken && tgConfig.chatId) {
    const res = await sendTelegramAutoBuffStatusMessage(tgConfig.botToken, tgConfig.chatId, payload)
    telegramSent = res.ok
    telegramError = res.error || null
  } else {
    telegramError = "Chưa cấu hình Telegram Bot Token hoặc Chat ID"
  }

  if (notifId) {
    try {
      await prisma.adminNotification.update({
        where: { id: notifId },
        data: {
          metadata: JSON.stringify({
            ...existingMeta,
            telegramSent,
            ...(telegramError ? { telegramError } : {}),
          }),
        },
      })
    } catch {}
  }
}
