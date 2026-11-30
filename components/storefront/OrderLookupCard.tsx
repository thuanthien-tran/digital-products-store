"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  Search,
  MessageCircle,
  ShoppingBag,
  ArrowUpRight,
  Clock,
  X,
  Loader2,
  AlertCircle,
  ShieldCheck,
} from "lucide-react"
import {
  getRecentOrders,
  removeRecentOrder,
  saveRecentOrder,
  type RecentOrderEntry,
} from "@/lib/recent-orders"

interface OrderLookupCardProps {
  zaloPhone: string
}

/** Extract /order/<id> and preserve any ?token=... query parameter if user pastes a full URL. */
function extractOrderPath(raw: string): string {
  const match = raw.match(/\/order\/([a-zA-Z0-9_-]+(?:\?[^\s#]*)?)/)
  return match?.[1] ? `/order/${match[1]}` : ""
}

export function OrderLookupCard({ zaloPhone }: OrderLookupCardProps) {
  const router = useRouter()
  const [orderInput, setOrderInput] = useState("")
  const [verifierInput, setVerifierInput] = useState("")
  const [recentOrders, setRecentOrders] = useState<RecentOrderEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    setRecentOrders(getRecentOrders())
  }, [])

  const trimmedCode = orderInput.trim()
  const extractedPath = trimmedCode ? extractOrderPath(trimmedCode) : ""

  const zaloMessage = trimmedCode
    ? `Chào shop CapyGo, mình cần hỗ trợ tra cứu đơn hàng: ${trimmedCode}`
    : "Chào shop CapyGo, mình cần hỗ trợ tra cứu đơn hàng."

  const zaloHref = `https://zalo.me/${zaloPhone}?text=${encodeURIComponent(zaloMessage)}`

  const handleLookupSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)

    if (extractedPath) {
      router.push(extractedPath)
      return
    }

    if (!trimmedCode) {
      setErrorMsg("Vui lòng nhập mã đơn hàng hoặc dán link đơn.")
      return
    }

    setLoading(true)
    try {
      const res = await fetch("/api/orders/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderCode: trimmedCode,
          verifier: verifierInput.trim(),
        }),
      })
      const data = await res.json().catch(() => ({}))

      if (!res.ok || !data?.redirectUrl) {
        setErrorMsg(data?.error || "Không tìm thấy đơn hàng khớp với thông tin bạn nhập.")
        return
      }

      if (data.orderId && data.code) {
        saveRecentOrder({
          id: data.orderId,
          code: data.code,
          createdAt: new Date().toISOString(),
        })
      }

      router.push(data.redirectUrl)
    } catch {
      setErrorMsg("Không thể kết nối tới máy chủ. Vui lòng thử lại.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* Recent Orders on this device */}
      {recentOrders.length > 0 && (
        <div className="rounded-2xl border border-[#24353D] bg-[#111B20] p-4 sm:p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="size-4 text-[#EAB067] shrink-0" />
              <h2 className="text-xs sm:text-sm font-semibold text-[#F3F6F8]">
                Đơn gần đây trên thiết bị này
              </h2>
            </div>
            <span className="text-[11px] text-[#9BAAB2]">Mở nhanh 1 chạm</span>
          </div>

          <div className="flex flex-wrap gap-2">
            {recentOrders.map((entry) => (
              <div
                key={entry.id}
                className="inline-flex items-center rounded-xl border border-[#24353D] bg-[#0B1216] overflow-hidden"
              >
                <Link
                  href={`/order/${entry.id}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#F3F6F8] hover:text-[#EAB067] hover:bg-[#18252B] transition-colors"
                >
                  <span className="font-mono">{entry.code}</span>
                  <ArrowUpRight className="size-3.5 text-[#EAB067]" />
                </Link>
                <button
                  type="button"
                  onClick={() => setRecentOrders(removeRecentOrder(entry.id))}
                  aria-label={`Xóa ${entry.code} khỏi danh sách gần đây`}
                  className="px-2 py-1.5 text-[#9BAAB2] hover:text-white hover:bg-[#18252B] border-l border-[#24353D] transition-colors cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Two-Factor Lookup Card */}
      <form
        onSubmit={handleLookupSubmit}
        className="rounded-2xl border border-[#24353D] bg-[#111B20] p-4 sm:p-6 space-y-4 shadow-[0_16px_36px_-20px_rgba(0,0,0,0.85)]"
      >
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label
              htmlFor="lookup-order-code"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#9BAAB2]"
            >
              Mã đơn hàng hoặc link đơn
            </label>
            <div className="flex gap-2">
              <input
                id="lookup-order-code"
                type="text"
                autoComplete="off"
                value={orderInput}
                onChange={(e) => {
                  setOrderInput(e.target.value)
                  if (errorMsg) setErrorMsg(null)
                }}
                placeholder="VD: AG123456 hoặc dán link /order/..."
                className="flex-1 min-w-0 h-10 sm:h-11 px-3.5 rounded-xl border border-[#24353D] bg-[#0B1216] text-xs sm:text-sm text-[#F3F6F8] placeholder:text-[#9BAAB2]/55 focus:outline-none focus:border-[#EAB067]/70 transition-colors"
              />
              {extractedPath && (
                <Link
                  href={extractedPath}
                  className="inline-flex items-center gap-1 h-10 sm:h-11 px-3.5 rounded-xl border border-[#EAB067]/45 bg-[#EAB067]/12 text-[#EAB067] font-semibold text-xs hover:bg-[#EAB067]/20 active:scale-[0.97] transition-btn shrink-0"
                >
                  <span>Mở đơn</span>
                  <ArrowUpRight className="size-3.5" />
                </Link>
              )}
            </div>
          </div>

          {!extractedPath && (
            <div className="space-y-1.5">
              <label
                htmlFor="lookup-order-verifier"
                className="block text-[11px] font-semibold uppercase tracking-wider text-[#9BAAB2]"
              >
                Email đặt hàng hoặc Mã mời Muse AI
              </label>
              <input
                id="lookup-order-verifier"
                type="text"
                autoComplete="email"
                value={verifierInput}
                onChange={(e) => {
                  setVerifierInput(e.target.value)
                  if (errorMsg) setErrorMsg(null)
                }}
                placeholder="Nhập email khi mua (hoặc Mã mời nếu là đơn Buff không email)"
                className="w-full h-10 sm:h-11 px-3.5 rounded-xl border border-[#24353D] bg-[#0B1216] text-xs sm:text-sm text-[#F3F6F8] placeholder:text-[#9BAAB2]/55 focus:outline-none focus:border-[#EAB067]/70 transition-colors"
              />
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200"
            >
              <AlertCircle className="size-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-10 sm:h-11 px-5 rounded-xl bg-[#EAB067] hover:bg-[#F4C483] text-[#0E161B] font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-btn cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed shadow-[0_8px_22px_-8px_rgba(234,176,103,0.55)]"
          >
            {loading ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                <span>Đang kiểm tra đơn hàng...</span>
              </>
            ) : (
              <>
                <Search className="size-4" strokeWidth={2.2} />
                <span>{extractedPath ? "Mở link đơn hàng" : "Tra cứu & Mở đơn"}</span>
              </>
            )}
          </button>
        </div>

        {/* Security & Zalo Fallback */}
        <div className="border-t border-[#24353D] pt-4 space-y-3">
          <div className="flex items-start gap-2.5 text-xs text-[#9BAAB2] leading-relaxed">
            <ShieldCheck className="size-4 text-[#34D399] shrink-0 mt-0.5" />
            <p>
              Nếu bạn quên mã đơn hoặc đã chuyển khoản nhưng chưa thấy cập nhật, hãy nhắn Zalo kèm{" "}
              <strong className="text-[#F3F6F8] font-medium">ảnh biên lai VietQR</strong> để được cấp lại link đơn ngay.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <a
              href={zaloHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl border border-[#24353D] bg-[#18252B] hover:bg-[#1F3038] hover:border-[#EAB067]/40 text-[#F3F6F8] font-semibold text-xs sm:text-sm active:scale-[0.98] transition-btn"
            >
              <MessageCircle className="size-4 text-[#EAB067] shrink-0" />
              <span>Nhắn Zalo hỗ trợ</span>
            </a>

            <Link
              href="/san-pham"
              className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl border border-[#24353D] bg-[#0B1216] hover:bg-[#18252B] text-[#9BAAB2] hover:text-[#F3F6F8] font-medium text-xs sm:text-sm active:scale-[0.98] transition-btn"
            >
              <ShoppingBag className="size-4 shrink-0" />
              <span>Xem sản phẩm</span>
            </Link>
          </div>
        </div>
      </form>
    </div>
  )
}
