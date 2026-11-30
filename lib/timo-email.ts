import crypto from "crypto"
import { ImapFlow } from "imapflow"
import { prisma } from "./db"
import { fulfillOrder, syncBuffFulfillmentsForOrder } from "./fulfillment"
import { redeemCouponReservation } from "./coupon-service"
import { getResolvedPaymentConfig } from "./payment-config"
import { getTelegramConfig } from "./telegram-config"

export interface TimoParsedTransaction {
  id: string
  amountIn: number
  description: string
  transactionDate?: string
  txTimeMs?: number
  fromAddress: string
  subject: string
  authVerified: boolean
}

interface TimoCache {
  cacheKey: string
  timestamp: number
  transactions: TimoParsedTransaction[]
}

let inMemoryCache: TimoCache | null = null
let inFlightFetch: Promise<TimoParsedTransaction[]> | null = null
const CACHE_TTL_MS = 6000

function decodeQuotedPrintable(input: string): Buffer {
  const unfolded = input.replace(/=\r?\n/g, "")
  const bytes: number[] = []
  for (let i = 0; i < unfolded.length; i++) {
    const ch = unfolded[i]
    if (ch === "=" && i + 2 < unfolded.length && /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))) {
      bytes.push(parseInt(unfolded.slice(i + 1, i + 3), 16))
      i += 2
    } else {
      const code = unfolded.charCodeAt(i)
      if (code <= 0xff) {
        bytes.push(code)
      } else {
        for (const b of Buffer.from(unfolded[i], "utf8")) {
          bytes.push(b)
        }
      }
    }
  }
  return Buffer.from(bytes)
}

function decodeMimeContent(rawBody: string, transferEncoding?: string): string {
  const enc = (transferEncoding || "").trim().toLowerCase()
  if (enc === "base64") {
    return Buffer.from(rawBody.replace(/\s+/g, ""), "base64").toString("utf8")
  }
  if (enc === "quoted-printable") {
    return decodeQuotedPrintable(rawBody).toString("utf8")
  }
  return rawBody
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<\/(p|div|tr|li|h[1-6]|td)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim()
}

function splitHeaderAndBody(rawPart: string): { headersText: string; bodyText: string } {
  const crlfIdx = rawPart.indexOf("\r\n\r\n")
  const lfIdx = rawPart.indexOf("\n\n")
  if (crlfIdx !== -1 && (lfIdx === -1 || crlfIdx < lfIdx)) {
    return { headersText: rawPart.slice(0, crlfIdx), bodyText: rawPart.slice(crlfIdx + 4) }
  }
  if (lfIdx !== -1) {
    return { headersText: rawPart.slice(0, lfIdx), bodyText: rawPart.slice(lfIdx + 2) }
  }
  return { headersText: rawPart, bodyText: "" }
}

function parseHeadersMap(headersText: string): Record<string, string> {
  const unfolded = headersText.replace(/\r?\n[ \t]+/g, " ")
  const map: Record<string, string> = {}
  for (const line of unfolded.split(/\r?\n/)) {
    const colonIdx = line.indexOf(":")
    if (colonIdx === -1) continue
    const key = line.slice(0, colonIdx).trim().toLowerCase()
    const val = line.slice(colonIdx + 1).trim()
    if (!map[key]) {
      map[key] = val
    } else {
      map[key] = `${map[key]}; ${val}`
    }
  }
  return map
}

function extractReadableTextFromMime(rawEmail: string): {
  headers: Record<string, string>
  text: string
} {
  const { headersText, bodyText } = splitHeaderAndBody(rawEmail)
  const headers = parseHeadersMap(headersText)
  const contentType = headers["content-type"] || "text/plain"
  const boundaryMatch = contentType.match(/boundary=["']?([^"';\s]+)["']?/i)

  if (!boundaryMatch) {
    const decoded = decodeMimeContent(bodyText, headers["content-transfer-encoding"])
    const text = /text\/html/i.test(contentType) ? stripHtmlToText(decoded) : decoded
    return { headers, text }
  }

  const boundary = boundaryMatch[1]
  const rawParts = bodyText.split(`--${boundary}`)
  let plainBest = ""
  let htmlBest = ""

  for (const part of rawParts) {
    const trimmed = part.trim()
    if (!trimmed || trimmed === "--") continue
    const nested = extractReadableTextFromMime(part.replace(/^\r?\n/, ""))
    const partCt = nested.headers["content-type"] || ""
    if (/text\/plain/i.test(partCt) && nested.text.trim()) {
      plainBest = plainBest || nested.text
    } else if (/text\/html/i.test(partCt) && nested.text.trim()) {
      htmlBest = htmlBest || nested.text
    } else if (nested.text.trim() && !plainBest) {
      plainBest = nested.text
    }
  }

  return { headers, text: plainBest || htmlBest }
}

function parseVnTimestampToMs(dateStr?: string): number | undefined {
  if (!dateStr) return undefined
  const m = dateStr.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})$/)
  if (!m) return undefined
  const [, dd, mm, yyyy, hh, min] = m
  const iso = `${yyyy}-${mm}-${dd}T${hh}:${min}:00+07:00`
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? undefined : ms
}

/**
 * Pure parser for Timo balance notification email content.
 * Matches exact format:
 * "Tài khoản Spend Account vừa tăng 2.000 VND vào 30/11/2026 17:44. Số dư hiện tại: 2.000 VND.
 *  Mô tả: ..."
 */
export function parseTimoBalanceEmailText(params: {
  text: string
  messageId?: string
  uid?: number
  fromAddress?: string
  subject?: string
  authResultsHeader?: string
  allowedDomains?: string[]
  requireAuthPass?: boolean
  internalDate?: Date
}): TimoParsedTransaction | null {
  const {
    text,
    messageId,
    uid,
    fromAddress = "",
    subject = "",
    authResultsHeader = "",
    allowedDomains = ["timo.vn"],
    requireAuthPass = true,
    internalDate,
  } = params

  const senderDomain = fromAddress.split("@")[1]?.toLowerCase().trim() || ""
  if (allowedDomains.length > 0 && senderDomain) {
    const domainAllowed = allowedDomains.some((dom) => {
      const cleanDom = dom.toLowerCase().trim()
      return Boolean(cleanDom) && (senderDomain === cleanDom || senderDomain.endsWith(`.${cleanDom}`))
    })
    if (!domainAllowed) return null
  }

  if (requireAuthPass) {
    const hasSpfPass = /\bspf=pass\b/i.test(authResultsHeader)
    const hasDkimPass = /\bdkim=pass\b/i.test(authResultsHeader)
    if (!hasSpfPass || !hasDkimPass) {
      return null
    }
  }

  const normalizedText = text.replace(/\r/g, "").replace(/[ \t]+/g, " ").trim()

  // Strictly match incoming credit ("vừa tăng ... VND"), never balance total or outgoing ("vừa giảm")
  const creditMatch = normalizedText.match(
    /vừa\s+tăng\s+([\d.,]+)\s*VND(?:\s+vào\s+(\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}))?/i
  )
  if (!creditMatch) {
    return null
  }

  const amountDigits = creditMatch[1].replace(/[.,]/g, "")
  const amountIn = Number(amountDigits)
  if (!Number.isFinite(amountIn) || amountIn <= 0) {
    return null
  }

  const txDateStr = creditMatch[2] || undefined
  const parsedTimeMs = parseVnTimestampToMs(txDateStr) ?? internalDate?.getTime()

  // Extract transfer description ("Mô tả: ..."), stopping cleanly before Timo's closing line
  let description = ""
  const descMatch = normalizedText.match(
    /Mô\s*tả:\s*([\s\S]+?)(?:\n\s*Cảm ơn|\n\s*Trân trọng|\n|$)/i
  )
  if (descMatch && descMatch[1]) {
    description = descMatch[1].replace(/\n+/g, " ").trim()
  }

  const idSeed =
    (messageId && messageId.trim()) ||
    `${uid || "no_uid"}|${txDateStr || ""}|${amountIn}|${description}`
  const idHash = crypto.createHash("sha256").update(idSeed).digest("hex").slice(0, 24)

  return {
    id: `timo_${idHash}`,
    amountIn,
    description,
    transactionDate: txDateStr || internalDate?.toISOString(),
    txTimeMs: parsedTimeMs,
    fromAddress,
    subject,
    authVerified: true,
  }
}

export async function fetchRecentTimoEmailTransactions(options?: {
  gmail?: string
  appPassword?: string
  allowedDomains?: string
  requireAuthPass?: boolean
  bypassCache?: boolean
}): Promise<{ ok: boolean; transactions: TimoParsedTransaction[]; error?: string }> {
  const cfg = await getResolvedPaymentConfig()
  const gmail = (options?.gmail ?? cfg.timoGmail).trim()
  const appPassword = (options?.appPassword ?? cfg.timoAppPassword).replace(/\s+/g, "").trim()
  const domainsRaw = options?.allowedDomains ?? cfg.timoSenderDomains
  const allowedDomains = domainsRaw
    .split(/[,\s;]+/)
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean)
  const requireAuthPass = options?.requireAuthPass ?? cfg.requireAuthPass

  if (!gmail || !appPassword) {
    return {
      ok: false,
      transactions: [],
      error: "Chưa cấu hình Gmail hoặc Mật khẩu ứng dụng Timo Email.",
    }
  }

  const cacheKey = `${gmail}:${appPassword.slice(-4)}:${allowedDomains.join(",")}:${requireAuthPass}`
  const now = Date.now()
  if (!options?.bypassCache && inMemoryCache && inMemoryCache.cacheKey === cacheKey && now - inMemoryCache.timestamp < CACHE_TTL_MS) {
    return { ok: true, transactions: inMemoryCache.transactions }
  }

  if (!options?.bypassCache && inFlightFetch) {
    const txs = await inFlightFetch
    return { ok: true, transactions: txs }
  }

  const runFetch = async (): Promise<TimoParsedTransaction[]> => {
    const client = new ImapFlow({
      host: "imap.gmail.com",
      port: 993,
      secure: true,
      auth: {
        user: gmail,
        pass: appPassword,
      },
      connectionTimeout: 8000,
      greetingTimeout: 6000,
      socketTimeout: 10000,
      logger: false,
    })

    const results: TimoParsedTransaction[] = []

    try {
      await client.connect()
      const lock = await client.getMailboxLock("INBOX")
      try {
        const sinceDate = new Date(Date.now() - 48 * 60 * 60 * 1000)
        const primaryDomain = allowedDomains[0] || "timo.vn"
        let uids = await client.search({ since: sinceDate, from: primaryDomain }, { uid: true })
        if (!Array.isArray(uids) || uids.length === 0) {
          uids = await client.search({ since: sinceDate, from: "Timo" }, { uid: true })
        }

        const recentUids = Array.isArray(uids) ? uids.slice(-25).reverse() : []
        if (recentUids.length > 0) {
          for await (const msg of client.fetch(
            recentUids,
            { uid: true, envelope: true, internalDate: true, source: true },
            { uid: true }
          )) {
            if (!msg.source) continue
            const rawEmail = msg.source.toString("utf8")
            const { headers, text } = extractReadableTextFromMime(rawEmail)
            const fromAddr =
              msg.envelope?.from?.[0]?.address ||
              headers["from"]?.match(/<([^>]+)>/)?.[1] ||
              headers["from"] ||
              ""

            const parsed = parseTimoBalanceEmailText({
              text,
              messageId: headers["message-id"] || msg.envelope?.messageId,
              uid: msg.uid,
              fromAddress: fromAddr,
              subject: msg.envelope?.subject || headers["subject"] || "",
              authResultsHeader: headers["authentication-results"] || "",
              allowedDomains,
              requireAuthPass,
              internalDate: msg.internalDate ? new Date(msg.internalDate) : undefined,
            })

            if (parsed) {
              results.push(parsed)
            }
          }
        }
      } finally {
        lock.release()
      }

      inMemoryCache = { cacheKey, timestamp: Date.now(), transactions: results }
      return results
    } finally {
      await client.logout().catch(() => {})
    }
  }

  try {
    if (!options?.bypassCache) {
      inFlightFetch = runFetch()
      const txs = await inFlightFetch
      return { ok: true, transactions: txs }
    }
    const txs = await runFetch()
    return { ok: true, transactions: txs }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Lỗi kết nối IMAP Gmail"
    console.warn("[Timo Email Fetch Error]:", msg)
    return { ok: false, transactions: [], error: msg }
  } finally {
    inFlightFetch = null
  }
}

async function notifyGenericPaidTelegram(orderCode: string, amount: number, email: string, status: string) {
  try {
    const { botToken, chatId } = await getTelegramConfig()
    if (!botToken || !chatId) return
    const text =
      status === "paid"
        ? `💳 <b>[TIMO EMAIL] ĐÃ NHẬN THANH TOÁN ĐƠN #${orderCode}</b>\n💰 Số tiền: <b>${new Intl.NumberFormat("vi-VN").format(amount)}đ</b>\n📧 Khách: ${email}`
        : `⏳ <b>[TIMO EMAIL] NHẬN MỘT PHẦN ĐƠN #${orderCode}</b>\n💰 Đã nhận: <b>${new Intl.NumberFormat("vi-VN").format(amount)}đ</b>`
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML" }),
      cache: "no-store",
    })
  } catch {}
}

/**
 * Matches Timo Email notification strictly by order.code and triggers live fulfillment.
 */
export async function reconcileOrderWithTimoEmail(orderId: string): Promise<{
  matched: boolean
  orderStatus: string
  amountReceived?: number
  message?: string
}> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { payments: true },
  })

  if (!order) {
    return { matched: false, orderStatus: "not_found" }
  }

  if (order.status === "paid") {
    return { matched: true, orderStatus: "paid" }
  }

  if (order.status === "refunded" || order.status === "cancelled") {
    return { matched: false, orderStatus: order.status }
  }

  const fetchRes = await fetchRecentTimoEmailTransactions()
  if (!fetchRes.ok || fetchRes.transactions.length === 0) {
    return { matched: false, orderStatus: order.status }
  }

  const cleanOrderCode = order.code.trim().toUpperCase()
  const rawCodeNoAg = cleanOrderCode.replace(/^AG/, "")
  const minValidTimeMs = order.createdAt.getTime() - 5 * 60 * 1000

  const matchedTx = fetchRes.transactions.find((tx) => {
    if (tx.txTimeMs && tx.txTimeMs < minValidTimeMs) return false
    const cleanContent = tx.description.toUpperCase().replace(/[^A-Z0-9]/g, "")
    return (
      cleanContent.includes(cleanOrderCode) ||
      (rawCodeNoAg.length >= 5 && cleanContent.includes(rawCodeNoAg))
    )
  })

  if (!matchedTx) {
    return { matched: false, orderStatus: order.status }
  }

  const txIdStr = matchedTx.id
  const existingPayment = await prisma.payment.findUnique({
    where: { transactionId: txIdStr },
  })

  let newlyRecordedAmount = 0
  if (!existingPayment) {
    await prisma.$transaction(async (tx) => {
      await tx.payment.create({
        data: {
          orderId: order.id,
          transactionId: txIdStr,
          gateway: "Timo Email",
          amount: Math.round(matchedTx.amountIn),
          content: matchedTx.description,
          transactionDate: matchedTx.transactionDate || null,
        },
      })

      const freshOrder = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { payments: true },
      })

      const totalPaid = freshOrder.payments.reduce((sum, p) => sum + p.amount, 0)
      const fullyPaid = totalPaid >= freshOrder.totalCents
      newlyRecordedAmount = totalPaid

      await tx.order.update({
        where: { id: order.id },
        data: { status: fullyPaid ? "processing" : "partially_paid" },
      })

      if (fullyPaid) {
        await redeemCouponReservation(order.id, tx)
      }
    })
  } else {
    newlyRecordedAmount = order.payments.reduce((sum, p) => sum + p.amount, 0)
  }

  const updatedOrder = await prisma.order.findUnique({
    where: { id: order.id },
    include: { payments: true },
  })

  const totalCurrentPaid =
    updatedOrder?.payments.reduce((sum, p) => sum + p.amount, 0) || newlyRecordedAmount
  const isFullyPaid = totalCurrentPaid >= order.totalCents

  if (isFullyPaid) {
    try {
      const fRes = await fulfillOrder(order.id)
      await syncBuffFulfillmentsForOrder(order.id)

      const isBuffOrder = Boolean(order.inviteCode || order.note?.includes("[BUFF_ADMIN_NOTIFY]"))
      if (!isBuffOrder && !existingPayment) {
        await notifyGenericPaidTelegram(order.code, matchedTx.amountIn, order.email, "paid")
      }

      return {
        matched: true,
        orderStatus: fRes.status || "paid",
        amountReceived: totalCurrentPaid,
        message: "Đã xác nhận thanh toán từ Email Timo! Đang tự động bàn giao.",
      }
    } catch (fulfillErr) {
      console.error(`[Timo Email Auto-Polling] Fulfillment Error #${order.code}:`, fulfillErr)
      return {
        matched: true,
        orderStatus: "processing",
        amountReceived: totalCurrentPaid,
      }
    }
  }

  if (!existingPayment) {
    await notifyGenericPaidTelegram(order.code, matchedTx.amountIn, order.email, "partially_paid")
  }

  return {
    matched: true,
    orderStatus: "partially_paid",
    amountReceived: totalCurrentPaid,
    message: `Đã nhận một phần tiền (${totalCurrentPaid.toLocaleString("vi-VN")}đ) qua Email Timo.`,
  }
}
