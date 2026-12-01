/**
 * AccGiaRe Affiliate (API v1) Client
 * Docs: https://accgiare.id.vn/api/v1/affiliate
 *
 * Auth header: Authorization: Bearer <API_KEY>
 * Endpoints:
 * - GET  /wallet           - Thông tin ví CTV & số dư khả dụng
 * - GET  /products         - Danh mục sản phẩm & giá sỉ / lẻ
 * - POST /orders           - Đặt mua qua ví CTV
 * - GET  /orders/:orderId  - Tra cứu trạng thái & deliverables đã giao
 */

import { prisma } from './db'
import { decryptSecret } from './crypto'

export const ACCGIARE_DEFAULT_BASE_URL = 'https://accgiare.id.vn/api/v1/affiliate'
export const ACCGIARE_BUFF_PRODUCT_ID = 'prod-buff-token-muse-ai'
export const ACCGIARE_BUFF_VARIANT_ID = 'var-buff-muse-under10b'
export const ACCGIARE_BUFF_WHOLESALE_PER_B = 1250

export interface AccgiareConfig {
  baseUrl: string
  apiKey: string
  timeoutMs?: number
}

export interface AccgiareWalletData {
  name: string
  code: string
  tier?: string
  availableBalanceVnd: number
  pendingBalanceVnd: number
  webhookUrl?: string | null
}

export interface AccgiareProductVariant {
  variantId: string
  name: string
  retailPriceVnd: number
  wholesalePriceVnd: number
  profitVnd: number
  commissionVnd?: number
  commissionType?: string
  commissionValue?: number
  minQuantity: number
  maxQuantity: number | null
  stockStatus?: string
}

export interface AccgiareProduct {
  productId: string
  name: string
  slug: string
  description: string
  deliveryType: string
  affiliateEnabled: boolean
  variants: AccgiareProductVariant[]
}

export interface AccgiareOrderResult {
  success: boolean
  orderId?: string
  orderNumber?: number | string
  regToken?: string
  totalCostVnd?: number
  remainingWalletBalanceVnd?: number
  status?: string
  completedB?: number
  deliverables?: string[]
  raw?: Record<string, unknown>
  error?: string
  statusCode?: number
  isInsufficientBalance?: boolean
  isOutOfStock?: boolean
}

function extractRegTokenFromAccgiareData(
  data: Record<string, unknown>,
  deliverables: string[]
): string | undefined {
  const directKeys = ['publicToken', 'orderToken', 'regToken', 'token', 'publicId']
  for (const k of directKeys) {
    const val = data[k]
    if (typeof val === 'string' && val.trim().length >= 8) {
      return val.trim()
    }
  }
  const urlKeys = ['orderUrl', 'trackingUrl', 'regUrl', 'url', 'link']
  for (const k of urlKeys) {
    const val = data[k]
    if (typeof val === 'string') {
      const m = val.match(/\/order\/([a-zA-Z0-9_-]{8,})/)
      if (m?.[1]) return m[1]
    }
  }
  for (const line of deliverables) {
    const m = line.match(/\/order\/([a-zA-Z0-9_-]{8,})/)
    if (m?.[1]) return m[1]
  }
  return undefined
}

function extractCompletedB(data: Record<string, unknown>): number | undefined {
  const raw =
    data.completedB ??
    data.completedQuantity ??
    data.completed_quantity ??
    data.completed
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw
  }
  return undefined
}

export function normalizeAccgiareBaseUrl(rawUrl?: string | null): string {
  const cleaned = (rawUrl || ACCGIARE_DEFAULT_BASE_URL).trim().replace(/\/+$/, '')
  if (!cleaned) return ACCGIARE_DEFAULT_BASE_URL
  if (/\/api\/v1\/affiliate$/i.test(cleaned)) return cleaned
  if (/^https?:\/\/[^/]+$/i.test(cleaned)) return `${cleaned}/api/v1/affiliate`
  return cleaned
}

function normalizeDeliverables(rawDeliverables: unknown): string[] {
  if (!Array.isArray(rawDeliverables)) return []
  return rawDeliverables
    .map((item) => {
      if (typeof item === 'string') return item.trim()
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>
        if (typeof obj.content === 'string') return obj.content.trim()
        if (typeof obj.value === 'string') return obj.value.trim()
        if (typeof obj.email === 'string' && typeof obj.password === 'string') {
          return `${obj.email}|${obj.password}`
        }
        return JSON.stringify(item)
      }
      return String(item ?? '').trim()
    })
    .filter(Boolean)
}

/**
 * Tìm ProviderConnection AccGiaRe Affiliate đang bật trong Database
 */
export async function getAccgiareActiveConnection(): Promise<{
  config: AccgiareConfig | null
  connectionId?: string
  connectionName?: string
  error?: string
}> {
  try {
    const conn = await prisma.providerConnection.findFirst({
      where: {
        isEnabled: true,
        OR: [
          { provider: 'accgiare' },
          { baseUrl: { contains: 'accgiare.id.vn' } },
        ],
      },
      orderBy: { createdAt: 'asc' },
    })

    if (!conn) {
      return {
        config: null,
        error: 'Chưa cấu hình hoặc chưa bật kết nối AccGiaRe Affiliate API.',
      }
    }

    let apiKey = ''
    try {
      apiKey = decryptSecret(conn.apiKeyEncrypted)
    } catch {
      return {
        config: null,
        error: 'Không thể giải mã API Key AccGiaRe Affiliate. Vui lòng lưu lại API Key trong Admin.',
      }
    }

    return {
      config: {
        baseUrl: normalizeAccgiareBaseUrl(conn.baseUrl),
        apiKey,
      },
      connectionId: conn.id,
      connectionName: conn.name,
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Database error'
    return { config: null, error: msg }
  }
}

/**
 * GET /wallet - Kiểm tra thông tin CTV & số dư ví khả dụng
 */
export async function getAccgiareWallet(
  config: AccgiareConfig
): Promise<{ success: boolean; wallet?: AccgiareWalletData; error?: string; statusCode?: number }> {
  const baseUrl = normalizeAccgiareBaseUrl(config.baseUrl)
  const timeoutMs = config.timeoutMs || 8000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const res = await fetch(`${baseUrl}/wallet`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
      cache: 'no-store',
    })
    clearTimeout(timer)

    const json = await res.json().catch(() => null)
    if (!res.ok || !json?.success) {
      return {
        success: false,
        statusCode: res.status,
        error: json?.error || json?.message || `AccGiaRe HTTP ${res.status}`,
      }
    }

    const d = json.data || {}
    const walletObj = d.wallet || {}

    return {
      success: true,
      statusCode: res.status,
      wallet: {
        name: String(d.name || ''),
        code: String(d.code || ''),
        tier:
          typeof d.tier === 'string'
            ? d.tier
            : d.tier && typeof d.tier === 'object' && typeof d.tier.name === 'string'
            ? d.tier.name
            : undefined,
        availableBalanceVnd: Number(walletObj.availableBalanceVnd ?? 0),
        pendingBalanceVnd: Number(walletObj.pendingBalanceVnd ?? 0),
        webhookUrl: d.webhookUrl ? String(d.webhookUrl) : null,
      },
    }
  } catch (err: unknown) {
    clearTimeout(timer)
    const msg = err instanceof Error ? err.message : 'Lỗi kết nối AccGiaRe Wallet API'
    return { success: false, error: msg }
  }
}

/**
 * GET /products - Lấy danh sách sản phẩm Affiliate
 */
export async function getAccgiareProducts(
  config: AccgiareConfig
): Promise<{ success: boolean; products?: AccgiareProduct[]; error?: string; statusCode?: number }> {
  const baseUrl = normalizeAccgiareBaseUrl(config.baseUrl)
  const timeoutMs = config.timeoutMs || 10000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const res = await fetch(`${baseUrl}/products`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
      cache: 'no-store',
    })
    clearTimeout(timer)

    const json = await res.json().catch(() => null)
    if (!res.ok) {
      return {
        success: false,
        statusCode: res.status,
        error: json?.error || json?.message || `AccGiaRe Products HTTP ${res.status}`,
      }
    }

    const list: AccgiareProduct[] = Array.isArray(json?.data)
      ? json.data
      : Array.isArray(json)
      ? json
      : []

    return { success: true, statusCode: res.status, products: list }
  } catch (err: unknown) {
    clearTimeout(timer)
    const msg = err instanceof Error ? err.message : 'Lỗi kết nối AccGiaRe Products API'
    return { success: false, error: msg }
  }
}

/**
 * POST /orders - Đặt hàng tự động trừ ví CTV
 */
export async function createAccgiareOrder(
  config: AccgiareConfig,
  params: {
    variantId: string
    quantity: number
    clientOrderId: string
    customerEmail?: string
    inviteCode?: string
    note?: string
  }
): Promise<AccgiareOrderResult> {
  const baseUrl = normalizeAccgiareBaseUrl(config.baseUrl)
  const timeoutMs = config.timeoutMs || 15000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const payload: Record<string, unknown> = {
      variantId: params.variantId,
      quantity: Math.max(1, Math.floor(params.quantity || 1)),
      clientOrderId: params.clientOrderId,
    }
    if (params.customerEmail && params.customerEmail.trim()) {
      payload.customerEmail = params.customerEmail.trim()
    }
    if (params.inviteCode && params.inviteCode.trim()) {
      const cleanInvite = params.inviteCode.trim().toUpperCase()
      payload.inviteCode = cleanInvite
      payload.note = params.note?.trim() || cleanInvite
    } else if (params.note && params.note.trim()) {
      payload.note = params.note.trim()
    }

    const res = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: 'no-store',
    })
    clearTimeout(timer)

    const json = await res.json().catch(() => null)
    if (!res.ok || json?.success === false) {
      const errMsg = String(json?.error || json?.message || `AccGiaRe Order HTTP ${res.status}`)
      const isInsufficientBalance =
        res.status === 400 || res.status === 402
          ? /số dư|tiền|ví|balance|không đủ|insufficient/i.test(errMsg)
          : false
      const isOutOfStock = /hết hàng|out of stock|stock|không đủ kho/i.test(errMsg)

      return {
        success: false,
        statusCode: res.status,
        error: errMsg,
        isInsufficientBalance,
        isOutOfStock,
        raw: json || undefined,
      }
    }

    const data = (json?.data || json || {}) as Record<string, unknown>
    const deliverables = normalizeDeliverables(data.deliverables)
    return {
      success: true,
      statusCode: res.status,
      orderId: data.orderId ? String(data.orderId) : undefined,
      orderNumber: data.orderNumber as number | string | undefined,
      regToken: extractRegTokenFromAccgiareData(data, deliverables),
      totalCostVnd: typeof data.totalCostVnd === 'number' ? data.totalCostVnd : undefined,
      remainingWalletBalanceVnd:
        typeof data.remainingWalletBalanceVnd === 'number' ? data.remainingWalletBalanceVnd : undefined,
      status: data.status ? String(data.status) : undefined,
      completedB: extractCompletedB(data),
      deliverables,
      raw: data,
    }
  } catch (err: unknown) {
    clearTimeout(timer)
    const msg = err instanceof Error ? err.message : 'Lỗi gọi AccGiaRe Orders API'
    return { success: false, error: msg }
  }
}

/**
 * GET /orders/:orderId - Kiểm tra trạng thái & deliverables của đơn hàng đã đặt
 */
export async function getAccgiareOrderStatus(
  config: AccgiareConfig,
  orderId: string
): Promise<AccgiareOrderResult> {
  const baseUrl = normalizeAccgiareBaseUrl(config.baseUrl)
  const timeoutMs = config.timeoutMs || 10000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const res = await fetch(`${baseUrl}/orders/${encodeURIComponent(orderId)}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
      cache: 'no-store',
    })
    clearTimeout(timer)

    const json = await res.json().catch(() => null)
    if (!res.ok || json?.success === false) {
      return {
        success: false,
        statusCode: res.status,
        error: String(json?.error || json?.message || `AccGiaRe Order Status HTTP ${res.status}`),
      }
    }

    const data = (json?.data || json || {}) as Record<string, unknown>
    const deliverables = normalizeDeliverables(data.deliverables)
    return {
      success: true,
      statusCode: res.status,
      orderId: data.orderId ? String(data.orderId) : orderId,
      orderNumber: data.orderNumber as number | string | undefined,
      regToken: extractRegTokenFromAccgiareData(data, deliverables),
      totalCostVnd: typeof data.totalCostVnd === 'number' ? data.totalCostVnd : undefined,
      status: data.status ? String(data.status) : undefined,
      completedB: extractCompletedB(data),
      deliverables,
      raw: data,
    }
  } catch (err: unknown) {
    clearTimeout(timer)
    const msg = err instanceof Error ? err.message : 'Lỗi tra cứu đơn AccGiaRe API'
    return { success: false, error: msg }
  }
}

export interface AccgiareRegJob {
  id?: number
  order_ref?: string
  target_email?: string
  auto_buff_count?: number
  status?: string
  step?: number
  phase?: string
  otp_submitted?: boolean
  otp_purpose?: string
  otp_error?: string
  otp_expires_at?: number
  resend_pending?: boolean
  invite_code?: string
  buff_order_ref?: string
  error_code?: string
  error_message?: string
  queue_position?: number
  pending_ahead?: number
  created_at?: string | null
  started_at?: string | null
  finished_at?: string | null
}

export function getAccgiareWebOrigin(rawUrl?: string | null): string {
  const normalized = normalizeAccgiareBaseUrl(rawUrl)
  try {
    return new URL(normalized).origin
  } catch {
    return 'https://accgiare.id.vn'
  }
}

export function isAccgiareRegJobCompleted(job?: AccgiareRegJob | null): boolean {
  if (!job) return false
  const st = (job.status || '').toLowerCase()
  if (st === 'completed' || st === 'done' || st === 'succeeded' || st === 'success') {
    return true
  }
  return Boolean(job.finished_at && !job.error_code && !job.error_message)
}

/**
 * GET /api/orders/:orderId/reg-status - Kiểm tra tiến trình đăng ký Muse VIP & trạng thái chờ OTP
 */
export async function getAccgiareRegStatus(
  config: AccgiareConfig,
  orderId: string
): Promise<{ success: boolean; found?: boolean; job?: AccgiareRegJob; error?: string }> {
  const origin = getAccgiareWebOrigin(config.baseUrl)
  const timeoutMs = config.timeoutMs || 8000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const res = await fetch(`${origin}/api/orders/${encodeURIComponent(orderId)}/reg-status`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
      cache: 'no-store',
    })
    clearTimeout(timer)

    const json = await res.json().catch(() => null)
    if (!res.ok || json?.success === false) {
      return {
        success: false,
        error: String(json?.error || json?.message || `AccGiaRe reg-status HTTP ${res.status}`),
      }
    }

    return {
      success: true,
      found: Boolean(json?.found),
      job: (json?.job as AccgiareRegJob) || undefined,
    }
  } catch (err: unknown) {
    clearTimeout(timer)
    const msg = err instanceof Error ? err.message : 'Lỗi kiểm tra tiến trình OTP AccGiaRe'
    return { success: false, error: msg }
  }
}

/**
 * POST /api/orders/:orderId/reg-otp - Đẩy trực tiếp mã OTP 6 số (hoặc yêu cầu gửi lại OTP) sang AccGiaRe
 */
export async function postAccgiareRegOtpAction(
  config: AccgiareConfig,
  orderId: string,
  payload: { action: 'submit'; otp_code: string } | { action: 'resend' }
): Promise<{ success: boolean; statusCode?: number; notFound?: boolean; message?: string; error?: string }> {
  const origin = getAccgiareWebOrigin(config.baseUrl)
  const timeoutMs = config.timeoutMs || 12000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const res = await fetch(`${origin}/api/orders/${encodeURIComponent(orderId)}/reg-otp`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: 'no-store',
    })
    clearTimeout(timer)

    const json = await res.json().catch(() => null)
    if (!res.ok || json?.success === false) {
      const errMsg = String(json?.error || json?.message || `AccGiaRe reg-otp HTTP ${res.status}`)
      const isNotFound = res.status === 404 || /không tìm thấy đơn/i.test(errMsg)
      return {
        success: false,
        statusCode: res.status,
        notFound: isNotFound,
        error: errMsg,
      }
    }

    return {
      success: true,
      statusCode: res.status,
      message: typeof json?.message === 'string' ? json.message : undefined,
    }
  } catch (err: unknown) {
    clearTimeout(timer)
    const msg = err instanceof Error ? err.message : 'Lỗi gửi OTP sang AccGiaRe'
    return { success: false, error: msg }
  }
}
