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
    return {
      success: true,
      statusCode: res.status,
      orderId: data.orderId ? String(data.orderId) : undefined,
      orderNumber: data.orderNumber as number | string | undefined,
      totalCostVnd: typeof data.totalCostVnd === 'number' ? data.totalCostVnd : undefined,
      remainingWalletBalanceVnd:
        typeof data.remainingWalletBalanceVnd === 'number' ? data.remainingWalletBalanceVnd : undefined,
      status: data.status ? String(data.status) : undefined,
      completedB: extractCompletedB(data),
      deliverables: normalizeDeliverables(data.deliverables),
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
    return {
      success: true,
      statusCode: res.status,
      orderId: data.orderId ? String(data.orderId) : orderId,
      orderNumber: data.orderNumber as number | string | undefined,
      totalCostVnd: typeof data.totalCostVnd === 'number' ? data.totalCostVnd : undefined,
      status: data.status ? String(data.status) : undefined,
      completedB: extractCompletedB(data),
      deliverables: normalizeDeliverables(data.deliverables),
      raw: data,
    }
  } catch (err: unknown) {
    clearTimeout(timer)
    const msg = err instanceof Error ? err.message : 'Lỗi tra cứu đơn AccGiaRe API'
    return { success: false, error: msg }
  }
}
