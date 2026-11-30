import crypto from "crypto"
import tls from "tls"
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

export interface ImapFetchedRawMessage {
  uid: number
  internalDate?: Date
  rawSource: string
}

interface TimoCache {
  cacheKey: string
  timestamp: number
  transactions: TimoParsedTransaction[]
}

let inMemoryCache: TimoCache | null = null
let inFlightFetch: Promise<TimoParsedTransaction[]> | null = null
const CACHE_TTL_MS = 6000

const IMAP_MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const

function formatImapDate(d: Date): string {
  const day = String(d.getUTCDate()).padStart(2, "0")
  const mon = IMAP_MONTHS[d.getUTCMonth()]
  const year = d.getUTCFullYear()
  return `${day}-${mon}-${year}`
}

function escapeImapString(val: string): string {
  return `"${val.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
}

/**
 * Literal-aware RFC 3501 completion check:
 * Scans lines while honoring `{N}\r\n<N bytes>` literals until `<TAG> (OK|NO|BAD)`.
 */
function findTaggedResponseEnd(buf: Buffer, tag: string): { endPos: number; statusLine: string } | null {
  let pos = 0
  const prefix = `${tag} `

  while (pos < buf.length) {
    const crlf = buf.indexOf("\r\n", pos)
    if (crlf === -1) return null

    const line = buf.slice(pos, crlf).toString("latin1")
    pos = crlf + 2

    if (line.startsWith(prefix)) {
      return { endPos: pos, statusLine: line }
    }

    const litMatch = line.match(/\{(\d+)\}$/)
    if (litMatch) {
      const litLen = parseInt(litMatch[1], 10)
      if (pos + litLen > buf.length) return null
      pos += litLen
    }
  }

  return null
}

/**
 * Parses literal-aware `UID FETCH ... (UID INTERNALDATE BODY.PEEK[])` response buffer.
 * Supports Gmail sending UID/INTERNALDATE either before or after the BODY[] literal.
 */
export function extractFetchedMessagesFromImapBuffer(rawBuf: Buffer): ImapFetchedRawMessage[] {
  const messages: ImapFetchedRawMessage[] = []
  let pos = 0
  let current: { uid: number; internalDate?: Date; rawSource: string } | null = null

  while (pos < rawBuf.length) {
    const crlf = rawBuf.indexOf("\r\n", pos)
    if (crlf === -1) break

    const line = rawBuf.slice(pos, crlf).toString("latin1")
    pos = crlf + 2

    const isFetchStart = /^\*\s+\d+\s+FETCH\s+\(/i.test(line)
    if (isFetchStart) {
      if (current && current.rawSource) {
        messages.push(current)
      }
      current = { uid: 0, rawSource: "" }
    }

    if (current) {
      const uidMatch = line.match(/\bUID\s+(\d+)/i)
      if (uidMatch) {
        current.uid = parseInt(uidMatch[1], 10)
      }
      const dateMatch = line.match(/\bINTERNALDATE\s+"([^"]+)"/i)
      if (dateMatch) {
        const parsedD = new Date(dateMatch[1])
        if (!Number.isNaN(parsedD.getTime())) {
          current.internalDate = parsedD
        }
      }
    }

    const litMatch = line.match(/\{(\d+)\}$/)
    if (litMatch) {
      const litLen = parseInt(litMatch[1], 10)
      if (pos + litLen > rawBuf.length) break
      const litBuf = rawBuf.slice(pos, pos + litLen)
      pos += litLen
      if (current && /BODY\[\]/i.test(line)) {
        current.rawSource = litBuf.toString("utf8")
      }
    } else if (current && line.trim() === ")" && current.rawSource) {
      messages.push(current)
      current = null
    }
  }

  if (current && current.rawSource) {
    messages.push(current)
  }

  return messages
}

class NativeTlsImapClient {
  private socket: tls.TLSSocket | null = null
  private recvBuf: Buffer = Buffer.alloc(0)
  private seq = 0
  private pendingWaiter: (() => void) | null = null
  private socketError: Error | null = null

  async connect(host: string, port: number, timeoutMs = 8000): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      let settled = false
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true
          this.socket?.destroy()
          reject(new Error("Kết nối IMAP Gmail quá thời gian chờ"))
        }
      }, timeoutMs)

      const sock = tls.connect({ host, port, servername: host }, () => {
        // Wait for server greeting line
      })
      this.socket = sock

      const onInitialData = (chunk: Buffer) => {
        this.recvBuf = Buffer.concat([this.recvBuf, chunk])
        const crlf = this.recvBuf.indexOf("\r\n")
        if (crlf !== -1) {
          const greeting = this.recvBuf.slice(0, crlf).toString("latin1")
          this.recvBuf = this.recvBuf.slice(crlf + 2)
          sock.off("data", onInitialData)
          sock.on("data", (d: Buffer) => {
            this.recvBuf = Buffer.concat([this.recvBuf, d])
            this.pendingWaiter?.()
          })
          clearTimeout(timer)
          if (!settled) {
            settled = true
            if (/^\*\s+(OK|PREAUTH)/i.test(greeting)) {
              resolve()
            } else {
              reject(new Error(`IMAP từ chối kết nối: ${greeting}`))
            }
          }
        }
      }

      sock.on("data", onInitialData)
      sock.on("error", (err) => {
        this.socketError = err
        this.pendingWaiter?.()
        clearTimeout(timer)
        if (!settled) {
          settled = true
          reject(err)
        }
      })
      sock.on("close", () => {
        this.pendingWaiter?.()
      })
    })
  }

  async command(cmd: string, timeoutMs = 10000): Promise<Buffer> {
    if (!this.socket || this.socket.destroyed) {
      throw new Error("Socket IMAP đã đóng")
    }
    this.seq += 1
    const tag = `A${String(this.seq).padStart(4, "0")}`
    const payload = `${tag} ${cmd}\r\n`

    return await new Promise<Buffer>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingWaiter = null
        reject(new Error(`Lệnh IMAP timeout (${cmd.split(" ")[0]})`))
      }, timeoutMs)

      const check = () => {
        if (this.socketError) {
          clearTimeout(timer)
          this.pendingWaiter = null
          reject(this.socketError)
          return
        }
        const match = findTaggedResponseEnd(this.recvBuf, tag)
        if (match) {
          const respBuf = this.recvBuf.slice(0, match.endPos)
          this.recvBuf = this.recvBuf.slice(match.endPos)
          clearTimeout(timer)
          this.pendingWaiter = null

          if (match.statusLine.startsWith(`${tag} OK`)) {
            resolve(respBuf)
          } else {
            reject(new Error(match.statusLine))
          }
        }
      }

      this.pendingWaiter = check
      this.socket!.write(payload, "utf8")
      check()
    })
  }

  close(): void {
    try {
      if (this.socket && !this.socket.destroyed) {
        this.socket.write(`A9999 LOGOUT\r\n`)
      }
    } catch {}
    try {
      this.socket?.destroy()
    } catch {}
    this.socket = null
  }
}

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

function extractReadableTextsFromMime(rawEmail: string): {
  headers: Record<string, string>
  plainText: string
  htmlText: string
} {
  const { headersText, bodyText } = splitHeaderAndBody(rawEmail)
  const headers = parseHeadersMap(headersText)
  const contentType = headers["content-type"] || "text/plain"
  const boundaryMatch = contentType.match(/boundary=["']?([^"';\s]+)["']?/i)

  if (!boundaryMatch) {
    const decoded = decodeMimeContent(bodyText, headers["content-transfer-encoding"])
    if (/text\/html/i.test(contentType)) {
      return { headers, plainText: "", htmlText: stripHtmlToText(decoded) }
    }
    return { headers, plainText: decoded, htmlText: "" }
  }

  const boundary = boundaryMatch[1]
  const rawParts = bodyText.split(`--${boundary}`)
  let plainBest = ""
  let htmlBest = ""

  for (const part of rawParts) {
    const trimmed = part.trim()
    if (!trimmed || trimmed === "--") continue
    const nested = extractReadableTextsFromMime(part.replace(/^\r?\n/, ""))
    if (!plainBest && nested.plainText.trim()) {
      plainBest = nested.plainText
    }
    if (!htmlBest && nested.htmlText.trim()) {
      htmlBest = nested.htmlText
    }
  }

  return { headers, plainText: plainBest, htmlText: htmlBest }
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
    const hasDmarcPass = /\bdmarc=pass\b/i.test(authResultsHeader)
    // Accept standard SPF+DKIM pass, or DMARC pass backed by SPF/DKIM alignment
    if (!((hasSpfPass && hasDkimPass) || (hasDmarcPass && (hasSpfPass || hasDkimPass)))) {
      return null
    }
  }

  const normalizedText = text.replace(/\r/g, "").replace(/[ \t]+/g, " ").trim()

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

  let description = ""
  const descMatch = normalizedText.match(
    /(?:Mô\s*tả|Nội\s*dung|Description)\s*:\s*([\s\S]+?)(?:\n\s*Cảm ơn|\n\s*Trân trọng|\n|$)/i
  )
  if (descMatch && descMatch[1]) {
    description = descMatch[1].replace(/\n+/g, " ").trim()
  }
  if (!description) {
    // Fallback: use full normalized body so order codes in non-standard templates still match
    description = normalizedText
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

function parseSearchUids(searchBuf: Buffer): number[] {
  const lines = searchBuf.toString("latin1").split(/\r?\n/)
  const uids: number[] = []
  for (const line of lines) {
    if (/^\*\s+SEARCH\b/i.test(line)) {
      const nums = line
        .replace(/^\*\s+SEARCH\s*/i, "")
        .trim()
        .split(/\s+/)
        .map((n) => parseInt(n, 10))
        .filter((n) => Number.isFinite(n) && n > 0)
      uids.push(...nums)
    }
  }
  return uids
}

export interface TimoFetchDiagnostics {
  searchedUids: number
  fetchedMessages: number
  authRejected: number
  parseRejected: number
}

export async function fetchRecentTimoEmailTransactions(options?: {
  gmail?: string
  appPassword?: string
  allowedDomains?: string
  requireAuthPass?: boolean
  bypassCache?: boolean
}): Promise<{
  ok: boolean
  transactions: TimoParsedTransaction[]
  error?: string
  diagnostics?: TimoFetchDiagnostics
}> {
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
  if (
    !options?.bypassCache &&
    inMemoryCache &&
    inMemoryCache.cacheKey === cacheKey &&
    now - inMemoryCache.timestamp < CACHE_TTL_MS
  ) {
    return { ok: true, transactions: inMemoryCache.transactions }
  }

  if (!options?.bypassCache && inFlightFetch) {
    const txs = await inFlightFetch
    return { ok: true, transactions: txs }
  }

  const runFetch = async (): Promise<{
    transactions: TimoParsedTransaction[]
    diagnostics: TimoFetchDiagnostics
  }> => {
    const client = new NativeTlsImapClient()
    const results: TimoParsedTransaction[] = []
    const diagnostics: TimoFetchDiagnostics = {
      searchedUids: 0,
      fetchedMessages: 0,
      authRejected: 0,
      parseRejected: 0,
    }

    try {
      await client.connect("imap.gmail.com", 993, 10000)
      await client.command(`LOGIN ${escapeImapString(gmail)} ${escapeImapString(appPassword)}`, 10000)
      await client.command(`EXAMINE "INBOX"`, 8000)

      const sinceStr = formatImapDate(new Date(Date.now() - 48 * 60 * 60 * 1000))
      const primaryDomain = allowedDomains[0] || "timo.vn"

      let searchBuf = await client.command(
        `UID SEARCH SINCE ${sinceStr} FROM ${escapeImapString(primaryDomain)}`,
        10000
      )
      let uids = parseSearchUids(searchBuf)

      if (uids.length === 0) {
        searchBuf = await client.command(
          `UID SEARCH SINCE ${sinceStr} FROM ${escapeImapString("Timo")}`,
          10000
        )
        uids = parseSearchUids(searchBuf)
      }

      diagnostics.searchedUids = uids.length
      // Fetch at most 10 newest emails so large HTML payloads don't hit IMAP timeout
      const recentUids = uids.slice(-10).reverse()
      if (recentUids.length > 0) {
        const uidSet = recentUids.join(",")
        const fetchBuf = await client.command(
          `UID FETCH ${uidSet} (UID INTERNALDATE BODY.PEEK[])`,
          25000
        )
        const rawMessages = extractFetchedMessagesFromImapBuffer(fetchBuf)
        diagnostics.fetchedMessages = rawMessages.length

        for (const msg of rawMessages) {
          const { headers, plainText, htmlText } = extractReadableTextsFromMime(msg.rawSource)
          const fromHeader = headers["from"] || ""
          const fromAddr = fromHeader.match(/<([^>]+)>/)?.[1] || fromHeader
          const authHeader = headers["authentication-results"] || ""

          const baseParams = {
            messageId: headers["message-id"],
            uid: msg.uid,
            fromAddress: fromAddr,
            subject: headers["subject"] || "",
            authResultsHeader: authHeader,
            allowedDomains,
            requireAuthPass,
            internalDate: msg.internalDate,
          }

          let parsed = plainText.trim()
            ? parseTimoBalanceEmailText({ ...baseParams, text: plainText })
            : null
          if (!parsed && htmlText.trim()) {
            parsed = parseTimoBalanceEmailText({ ...baseParams, text: htmlText })
          }

          if (parsed) {
            results.push(parsed)
          } else {
            if (requireAuthPass) {
              const hasSpfPass = /\bspf=pass\b/i.test(authHeader)
              const hasDkimPass = /\bdkim=pass\b/i.test(authHeader)
              const hasDmarcPass = /\bdmarc=pass\b/i.test(authHeader)
              if (!((hasSpfPass && hasDkimPass) || (hasDmarcPass && (hasSpfPass || hasDkimPass)))) {
                diagnostics.authRejected++
                continue
              }
            }
            diagnostics.parseRejected++
          }
        }
      }

      inMemoryCache = { cacheKey, timestamp: Date.now(), transactions: results }
      return { transactions: results, diagnostics }
    } finally {
      client.close()
    }
  }

  try {
    if (!options?.bypassCache) {
      inFlightFetch = runFetch().then((r) => r.transactions)
      const txs = await inFlightFetch
      return { ok: true, transactions: txs }
    }
    const { transactions, diagnostics } = await runFetch()
    return { ok: true, transactions, diagnostics }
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
export async function reconcileOrderWithTimoEmail(
  orderId: string,
  options?: { bypassCache?: boolean }
): Promise<{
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

  const fetchRes = await fetchRecentTimoEmailTransactions({
    bypassCache: Boolean(options?.bypassCache),
  })
  if (!fetchRes.ok) {
    return {
      matched: false,
      orderStatus: order.status,
      message: `Lỗi đọc Email Timo: ${fetchRes.error || "Không thể kết nối Gmail IMAP"}`,
    }
  }
  if (fetchRes.transactions.length === 0) {
    const diag = fetchRes.diagnostics
    const diagNote = diag
      ? ` (Tìm thấy ${diag.searchedUids} mail Timo, đã đọc ${diag.fetchedMessages}, lọc xác thực ${diag.authRejected}, không khớp mẫu ${diag.parseRejected})`
      : ""
    return {
      matched: false,
      orderStatus: order.status,
      message: `Chưa thấy email biến động số dư Timo khớp mã đơn.${diagNote}`,
    }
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

let lastBatchReconcileMs = 0

/**
 * Background / admin batch sweep: checks recent Timo emails once and reconciles
 * all pending/partially_paid orders (even if the customer closed their browser tab).
 */
export async function reconcilePendingTimoOrders(options?: { force?: boolean }): Promise<{
  checked: number
  matchedCount: number
}> {
  const now = Date.now()
  if (!options?.force && now - lastBatchReconcileMs < 12_000) {
    return { checked: 0, matchedCount: 0 }
  }
  lastBatchReconcileMs = now

  const cfg = await getResolvedPaymentConfig()
  if (cfg.activeProvider !== "timo_email") {
    return { checked: 0, matchedCount: 0 }
  }

  const pendingOrders = await prisma.order.findMany({
    where: {
      status: { in: ["pending", "partially_paid"] },
      createdAt: { gte: new Date(now - 24 * 60 * 60 * 1000) },
    },
    select: { id: true },
    orderBy: { createdAt: "desc" },
    take: 30,
  })

  if (pendingOrders.length === 0) {
    return { checked: 0, matchedCount: 0 }
  }

  // Warm the 6s in-memory IMAP cache once so all pending orders share one IMAP fetch
  const fetchRes = await fetchRecentTimoEmailTransactions({ bypassCache: Boolean(options?.force) })
  if (!fetchRes.ok || fetchRes.transactions.length === 0) {
    return { checked: pendingOrders.length, matchedCount: 0 }
  }

  let matchedCount = 0
  for (const o of pendingOrders) {
    try {
      const res = await reconcileOrderWithTimoEmail(o.id)
      if (res.matched) matchedCount++
    } catch (err) {
      console.error(`[Timo Batch Reconcile Error] order=${o.id}:`, err)
    }
  }

  return { checked: pendingOrders.length, matchedCount }
}
