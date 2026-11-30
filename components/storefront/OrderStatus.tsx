"use client"

import { useEffect, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { CheckCircle2, Copy, Check, AlertCircle, AlertTriangle, Loader2, Clock, ArrowLeft, RefreshCw, Zap, MessageCircle } from "lucide-react"
import { formatPrice } from "@/lib/utils"
import { generateVietQRUrl, isTimoBankCode } from "@/lib/vietqr"
import { useToast } from "@/hooks/use-toast"
import { Button } from "@/components/ui/button"
import { saveRecentOrder } from "@/lib/recent-orders"

const ZALO_PHONE = (process.env.NEXT_PUBLIC_ZALO_PHONE_1 || "0356970964").replace(/\D/g, "")

interface OrderStatusProps {
  orderId: string
  initialStatus: string
  createdAt?: string
  orderCode: string
  subtotalCents?: number
  discountCents?: number
  couponCode?: string | null
  totalCents: number
  totalPaid?: number
  remainingCents?: number
  email: string
  qrUrl: string
  bankName: string
  accountNumber: string
  accountName: string
  items: Array<{
    productName: string
    variantName: string
    priceCents: number
    quantity?: number
    tokenAmountB?: number | null
    inviteCode?: string | null
    buffFulfillment?: {
      status: string
      usedMethod?: string | null
      tokenAmountB: number
      completedB?: number | null
      providerOrderCode?: string | null
      inviteCode?: string | null
      errorMessage?: string | null
      buffNote?: string | null
    } | null
    serials?: string[]
    serial?: string | null
    serviceInstructions: string | null
  }>
}

export function OrderStatus({
  orderId,
  initialStatus,
  createdAt,
  orderCode,
  subtotalCents,
  discountCents = 0,
  couponCode,
  totalCents,
  totalPaid: initialTotalPaid = 0,
  remainingCents: initialRemainingCents,
  email,
  qrUrl,
  bankName,
  accountNumber,
  accountName,
  items,
}: OrderStatusProps) {
  const { toast } = useToast()
  const [status, setStatus] = useState(initialStatus)
  const [totalPaid, setTotalPaid] = useState(initialTotalPaid)
  const [remainingCents, setRemainingCents] = useState(
    initialRemainingCents !== undefined ? initialRemainingCents : Math.max(0, totalCents - initialTotalPaid)
  )
  const [currentItems, setCurrentItems] = useState(items)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [pollingError, setPollingError] = useState(false)
  const [qrLoaded, setQrLoaded] = useState(true)
  const [verifying, setVerifying] = useState(false)

  // 30-minute (1800s) countdown timer
  const ORDER_TIMEOUT_SECONDS = 30 * 60
  const [secondsLeft, setSecondsLeft] = useState<number>(ORDER_TIMEOUT_SECONDS)

  // Remember order on this browser for quick re-open on /lookup
  useEffect(() => {
    if (!orderId || !orderCode) return
    saveRecentOrder({
      id: orderId,
      code: orderCode,
      createdAt: createdAt || new Date().toISOString(),
    })
  }, [orderId, orderCode, createdAt])

  // Countdown tick effect every 1 second
  useEffect(() => {
    if (status !== "pending") return

    const syncRemaining = () => {
      if (!createdAt) return ORDER_TIMEOUT_SECONDS
      const createdTime = new Date(createdAt).getTime()
      const elapsed = Math.floor((Date.now() - createdTime) / 1000)
      return Math.max(0, ORDER_TIMEOUT_SECONDS - elapsed)
    }

    const initTimer = setTimeout(() => {
      const rem = syncRemaining()
      setSecondsLeft(rem)
      if (rem <= 0) {
        setStatus("cancelled")
      }
    }, 0)

    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setStatus("cancelled")
          clearInterval(timer)
          return 0
        }
        return prev - 1
      })
    }, 1000)

    return () => {
      clearTimeout(initTimer)
      clearInterval(timer)
    }
  }, [status, createdAt, ORDER_TIMEOUT_SECONDS])

  const formatCountdown = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60)
    const secs = totalSec % 60
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
  }

  const hasPendingBuff = currentItems.some(
    (it) =>
      it.buffFulfillment &&
      (it.buffFulfillment.status === "submitting" ||
        it.buffFulfillment.status === "processing" ||
        (it.buffFulfillment.usedMethod === "manual_queue" && it.buffFulfillment.status === "pending"))
  )

  // Polling check order status until paid (+ any active buff job settles) or cancelled/refunded
  useEffect(() => {
    if (status === "cancelled" || status === "refunded") return
    if (status === "paid" && !hasPendingBuff) return

    const pollMs = status === "paid" ? 4000 : 3000
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/orders/${orderId}/status`)
        if (!res.ok) throw new Error("Network response not ok")
        const data = await res.json()
        setPollingError(false)

        if (data.status) {
          setStatus(data.status)
        }
        if (typeof data.totalPaid === "number") {
          setTotalPaid(data.totalPaid)
        }
        if (typeof data.remainingCents === "number") {
          setRemainingCents(data.remainingCents)
        }
        if (Array.isArray(data.items)) {
          setCurrentItems(data.items)
        }

        const stillBuffing = Array.isArray(data.items)
          ? data.items.some(
              (it: { buffFulfillment?: { status?: string; usedMethod?: string | null } | null }) =>
                it.buffFulfillment?.status === "submitting" ||
                it.buffFulfillment?.status === "processing" ||
                (it.buffFulfillment?.usedMethod === "manual_queue" &&
                  it.buffFulfillment?.status === "pending")
            )
          : false

        if (
          data.status === "cancelled" ||
          data.status === "refunded" ||
          (data.status === "paid" && !stillBuffing)
        ) {
          clearInterval(interval)
        }
      } catch {
        setPollingError(true)
      }
    }, pollMs)

    return () => clearInterval(interval)
  }, [orderId, status, hasPendingBuff])

  const copyText = (text: string, keyName: string) => {
    navigator.clipboard.writeText(text)
    setCopiedKey(keyName)
    setTimeout(() => setCopiedKey(null), 2000)
    toast({ title: "Đã sao chép", description: text, variant: "default" })
  }

  const handleManualCheck = async () => {
    if (verifying) return
    setVerifying(true)
    try {
      const res = await fetch(`/api/orders/${orderId}/verify`, { method: "POST" })
      const data = await res.json()
      if (data.status) {
        setStatus(data.status)
      }
      if (data.paid || data.status === "paid") {
        toast({
          title: "Thanh toán thành công!",
          description: "Hệ thống đã nhận diện được giao dịch ngân hàng và tự động duyệt đơn.",
          variant: "default",
        })
      } else {
        toast({
          title: "Đang kiểm tra...",
          description: data.message || "Chưa tìm thấy giao dịch khớp mã. Nếu vừa chuyển, vui lòng đợi vài giây rồi thử lại.",
          variant: "default",
        })
      }
    } catch {
      toast({
        title: "Lỗi kết nối",
        description: "Không thể kiểm tra ngay bây giờ. Vui lòng thử lại sau.",
        variant: "destructive",
      })
    } finally {
      setVerifying(false)
    }
  }

  // CASE 1: ĐÃ THANH TOÁN THÀNH CÔNG (Hiển thị Serial/Key)
  if (status === "paid") {
    return (
      <div className="space-y-6">
        {/* Status Confirmation Banner */}
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-left flex items-start gap-3.5">
          <CheckCircle2 className="size-5 text-emerald-400 shrink-0 mt-0.5" strokeWidth={2} />
          <div className="space-y-1">
            <h2 className="text-base font-bold text-foreground">Thanh toán thành công</h2>
            <p className="text-xs text-muted-foreground leading-relaxed flex flex-wrap items-center gap-1.5">
              <span>Đơn hàng</span>
              <button
                type="button"
                onClick={() => copyText(orderCode, "paid-order-code")}
                className="inline-flex items-center gap-1 font-mono font-semibold text-foreground bg-background/60 hover:bg-background px-1.5 py-0.5 rounded border border-border/70 cursor-pointer"
                title="Sao chép mã đơn"
              >
                <span>#{orderCode}</span>
                {copiedKey === "paid-order-code" ? (
                  <Check className="size-3 text-emerald-400" />
                ) : (
                  <Copy className="size-3 text-muted-foreground" />
                )}
              </button>
              <span>đã được ghi nhận. Thông tin tài khoản được lưu trực tiếp dưới đây.</span>
            </p>
          </div>
        </div>

        {/* Serials / Credentials List */}
        <div className="space-y-4">
          {currentItems.map((item, idx) => {
            const serialList =
              item.serials && item.serials.length > 0
                ? item.serials
                : item.serial
                ? item.serial.split("\n").filter(Boolean)
                : []

            return (
              <div key={idx} className="rounded-xl border border-border bg-card p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-border/60 pb-3">
                  <div>
                    <h3 className="font-semibold text-sm text-foreground">{item.productName}</h3>
                    <p className="text-xs text-muted-foreground">{item.variantName}</p>
                  </div>
                  <span className="text-sm font-bold text-foreground">{formatPrice(item.priceCents)}</span>
                </div>

                {/* Buff Token Muse AI Status Display */}
                {(item.buffFulfillment || item.tokenAmountB) ? (
                  <div className="space-y-3 p-4 rounded-xl border border-caramel/30 bg-caramel/5">
                    <div className="flex items-center justify-between pb-2 border-b border-caramel/20">
                      <span className="text-xs font-bold text-caramel uppercase tracking-wider flex items-center gap-1.5">
                        <Zap className="size-3.5" />
                        Tiến trình nạp Token Muse AI
                      </span>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                        item.buffFulfillment?.status === 'succeeded'
                          ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                          : item.buffFulfillment?.status === 'failed' || item.buffFulfillment?.status === 'needs_review'
                          ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                          : 'bg-caramel/20 text-caramel border border-caramel/40 animate-pulse'
                      }`}>
                        {item.buffFulfillment?.status === 'succeeded'
                          ? '✓ Đã hoàn tất'
                          : item.buffFulfillment?.status === 'needs_review'
                          ? 'Cần kiểm tra bù'
                          : item.buffFulfillment?.status === 'failed'
                          ? 'Cần hỗ trợ'
                          : item.buffFulfillment?.usedMethod === 'manual_queue'
                          ? '⏳ Chờ Admin nạp'
                          : 'Đang xử lý tự động'}
                      </span>
                    </div>

                    {/* Live Progress Bar (shown for auto providers or once succeeded) */}
                    {item.buffFulfillment &&
                      (item.buffFulfillment.usedMethod !== "manual_queue" ||
                        item.buffFulfillment.status === "succeeded") && (
                      <div className="space-y-1">
                        {(() => {
                          const targetB = item.buffFulfillment.tokenAmountB || item.tokenAmountB || 1
                          const doneB =
                            item.buffFulfillment.status === "succeeded"
                              ? targetB
                              : Math.min(targetB, item.buffFulfillment.completedB ?? 0)
                          const pct = Math.max(0, Math.min(100, Math.round((doneB / targetB) * 100)))
                          return (
                            <>
                              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                                <span>Tiến độ nạp:</span>
                                <span className="font-mono font-semibold text-foreground">
                                  {doneB}/{targetB}B ({pct}%)
                                </span>
                              </div>
                              <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                                <div
                                  style={{ width: `${pct}%` }}
                                  className={`h-full rounded-full transition-[width] duration-300 ${
                                    item.buffFulfillment.status === "succeeded"
                                      ? "bg-emerald-400"
                                      : item.buffFulfillment.status === "failed" ||
                                        item.buffFulfillment.status === "needs_review"
                                      ? "bg-rose-400"
                                      : "bg-primary"
                                  }`}
                                />
                              </div>
                            </>
                          )
                        })()}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div className="p-2.5 rounded-lg bg-secondary/50 border border-border">
                        <span className="text-muted-foreground block text-[11px]">Gói nạp:</span>
                        <strong className="text-foreground text-sm font-bold">
                          {item.tokenAmountB || item.buffFulfillment?.tokenAmountB}B Token (~{(item.tokenAmountB || item.buffFulfillment?.tokenAmountB || 1)} tỷ Token)
                        </strong>
                      </div>

                      <div className="p-2.5 rounded-lg bg-secondary/50 border border-border flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-muted-foreground block text-[11px]">Mã mời (Invite Code):</span>
                          <strong className="text-caramel font-mono text-sm tracking-wider">
                            {item.inviteCode || item.buffFulfillment?.inviteCode || 'N/A'}
                          </strong>
                        </div>
                        {(item.inviteCode || item.buffFulfillment?.inviteCode) && (
                          <button
                            type="button"
                            onClick={() =>
                              copyText(
                                item.inviteCode || item.buffFulfillment?.inviteCode || "",
                                `invite-${idx}`
                              )
                            }
                            className="p-1.5 rounded-md hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors shrink-0 cursor-pointer"
                            aria-label="Sao chép mã mời"
                            title="Sao chép mã mời"
                          >
                            {copiedKey === `invite-${idx}` ? (
                              <Check className="size-4 text-emerald-400" />
                            ) : (
                              <Copy className="size-4" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {item.buffFulfillment?.providerOrderCode && (
                      <div className="text-[11px] text-muted-foreground flex items-center justify-between pt-1">
                        <span>Mã vận đơn đại lý:</span>
                        <span className="font-mono text-foreground font-semibold">#{item.buffFulfillment.providerOrderCode}</span>
                      </div>
                    )}

                    {item.buffFulfillment?.status === 'succeeded' ? (
                      <div className="space-y-1.5">
                        <p className="text-xs text-emerald-400 font-medium">
                          ✓ Lệnh nạp token đã hoàn tất thành công. Vui lòng mở tài khoản Muse AI của bạn để kiểm tra số dư token!
                        </p>
                        {item.buffFulfillment.buffNote && (
                          <p className="text-xs text-foreground/90 bg-secondary/50 border border-border/70 rounded-lg px-2.5 py-1.5">
                            <span className="text-muted-foreground">Ghi chú: </span>
                            {item.buffFulfillment.buffNote}
                          </p>
                        )}
                      </div>
                    ) : item.buffFulfillment?.status === 'failed' || item.buffFulfillment?.status === 'needs_review' ? (
                      <p className="text-xs text-rose-400">
                        {item.buffFulfillment.errorMessage || 'Lệnh nạp đang được hỗ trợ viên kiểm tra lại.'}
                      </p>
                    ) : item.buffFulfillment?.usedMethod === 'manual_queue' ? (
                      <div className="space-y-2.5">
                        <p className="text-xs text-muted-foreground leading-relaxed">
                          ✓ Đã nhận thanh toán! Thông tin <strong className="text-foreground">Mã mời &amp; Số lượng Token</strong> đã được gửi thông báo tới Admin để tiến hành nạp cho bạn ngay.
                        </p>
                        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200/95 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <p className="leading-relaxed">
                            ⏳ Hệ thống đã tiếp nhận đơn Buff vào hàng chờ (thời gian xử lý dự kiến <strong className="text-amber-100">5–10 phút</strong>). Nếu quá 10 phút tài khoản vẫn chưa cộng Token, bạn vui lòng <strong className="text-amber-100">liên hệ Admin</strong> để được kiểm tra trực tiếp.
                          </p>
                          <a
                            href={`https://zalo.me/${ZALO_PHONE}?text=${encodeURIComponent(
                              `Chào Admin, mình cần kiểm tra đơn Buff #${orderCode} (${item.tokenAmountB || item.buffFulfillment?.tokenAmountB || ""}B - Mã mời: ${item.inviteCode || item.buffFulfillment?.inviteCode || ""})`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 font-bold text-[11px] whitespace-nowrap shrink-0 self-start sm:self-center transition-colors"
                          >
                            <MessageCircle className="size-3.5" />
                            <span>Liên hệ Admin</span>
                          </a>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        ⚡ Hệ thống đang tự động nạp token vào tài khoản Muse AI của bạn theo mã mời đã cung cấp. Vui lòng giữ nguyên trang hoặc kiểm tra lại sau ít phút.
                      </p>
                    )}
                  </div>
                ) : serialList.length > 0 ? (
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">
                      Thông tin tài khoản bàn giao ({serialList.length} mục)
                    </label>
                    <div className="space-y-2">
                      {serialList.map((serialContent, sIdx) => (
                        <div
                          key={sIdx}
                          className="relative rounded-lg border border-border bg-secondary/60 p-3.5 font-mono text-xs sm:text-sm text-foreground break-all select-all flex items-center justify-between gap-3"
                        >
                          <span>{serialContent}</span>
                          <button
                            type="button"
                            onClick={() => copyText(serialContent, `serial-${idx}-${sIdx}`)}
                            className="p-1.5 rounded-md hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors shrink-0"
                            aria-label="Sao chép tài khoản"
                          >
                            {copiedKey === `serial-${idx}-${sIdx}` ? (
                              <Check className="size-4 text-emerald-400" />
                            ) : (
                              <Copy className="size-4" />
                            )}
                          </button>
                        </div>
                      ))}
                    </div>

                    {item.serviceInstructions && (
                      <div className="pt-2">
                        <span className="text-xs font-semibold text-muted-foreground block mb-1">
                          Hướng dẫn kích hoạt:
                        </span>
                        <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-line p-3 rounded-md bg-secondary/30 border border-border/40">
                          {item.serviceInstructions}
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-3 rounded-md border border-amber-500/30 bg-amber-500/10 text-xs text-amber-300">
                    Tài khoản đang được chuẩn bị và sẽ cập nhật tại đây trong vài phút.
                  </div>
                )}
              </div>
            )
          })}
        </div>

        {/* Chi tiết thanh toán & mã giảm giá */}
        <div className="rounded-xl border border-border/70 bg-card p-4 space-y-2 text-xs">
          <div className="flex items-center justify-between text-muted-foreground">
            <span>Tạm tính:</span>
            <span className="tabular-nums font-medium text-foreground">{formatPrice(subtotalCents || totalCents)}</span>
          </div>
          {discountCents > 0 && (
            <div className="flex items-center justify-between text-emerald-400 font-medium">
              <span>Mã giảm giá {couponCode ? `(${couponCode})` : ""}:</span>
              <span className="tabular-nums">−{formatPrice(discountCents)}</span>
            </div>
          )}
          <div className="pt-2 border-t border-border/50 flex items-center justify-between font-bold text-sm">
            <span className="text-foreground">Tổng đã thanh toán:</span>
            <span className="text-emerald-400 tabular-nums">{formatPrice(totalCents)}</span>
          </div>
        </div>

        <p className="text-center text-xs text-muted-foreground">
          {email && !email.endsWith("@capygo.local") ? (
            <>
              Bạn có thể đánh dấu lưu lại đường dẫn này hoặc kiểm tra hộp thư email{" "}
              <span className="font-medium text-foreground">{email}</span> để xem lại thông tin đơn hàng bất kỳ lúc nào.
            </>
          ) : (
            <>Bạn có thể lưu lại đường dẫn này hoặc sao chép mã đơn để tra cứu tiến độ bất kỳ lúc nào.</>
          )}
        </p>
      </div>
    )
  }

  // CASE 2: ĐƠN ĐÃ HỦY (DO QUÁ 10 PHÚT HOẶC ADMIN HỦY)
  if (status === "cancelled") {
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-destructive/40 bg-destructive/10 p-6 sm:p-7 text-center space-y-4">
          <div className="size-12 rounded-full bg-destructive/20 border border-destructive/30 flex items-center justify-center mx-auto text-destructive">
            <AlertCircle className="size-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-foreground">Đơn hàng đã hết hạn thanh toán</h2>
            <p className="text-xs text-muted-foreground leading-relaxed max-w-sm mx-auto">
              Đơn hàng <span className="font-mono font-semibold text-foreground">#{orderCode}</span> đã tự động bị hủy do quá thời gian chờ thanh toán 30 phút.
            </p>
          </div>
          <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/20 p-3 rounded-xl max-w-md mx-auto leading-relaxed">
            ⚠️ <strong>Lưu ý:</strong> Vui lòng không quét mã chuyển khoản cho đơn hàng này. Nếu bạn đã lỡ chuyển khoản muộn, vui lòng liên hệ Zalo CSKH để được kích hoạt đơn hoặc hỗ trợ hoàn tiền ngay.
          </p>
          <div className="pt-2 flex flex-col sm:flex-row justify-center gap-3">
            <Link
              href="/"
              className="h-11 px-4 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:bg-caramel-light transition-btn inline-flex items-center justify-center gap-1.5"
            >
              <ArrowLeft className="size-4" />
              <span>Quay lại tạo đơn mới</span>
            </Link>
            <a
              href={`https://zalo.me/${ZALO_PHONE}?text=${encodeURIComponent(`Chào shop CapyGo, mình cần hỗ trợ đơn hàng hết hạn #${orderCode}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="h-11 px-4 rounded-xl border border-border bg-card hover:bg-secondary text-foreground text-sm font-medium transition-btn inline-flex items-center justify-center gap-1.5"
            >
              <MessageCircle className="size-4 text-primary" />
              <span>Liên hệ Zalo</span>
            </a>
          </div>
        </div>
      </div>
    )
  }

  // CASE 3: ĐƠN ĐÃ HOÀN TIỀN
  if (status === "refunded") {
    return (
      <div className="rounded-xl border border-border bg-secondary/50 p-6 text-center space-y-3">
        <AlertCircle className="size-8 text-muted-foreground mx-auto" />
        <h2 className="text-base font-bold text-foreground">Đơn hàng đã hoàn tiền</h2>
        <p className="text-xs text-muted-foreground">
          Đơn #{orderCode} đã được xử lý hoàn tiền. Vui lòng liên hệ CSKH nếu bạn cần hỗ trợ thêm.
        </p>
      </div>
    )
  }

  // CASE 4: ĐÃ THANH TOÁN ĐỦ — ĐANG XUẤT KHO (PROCESSING)
  if (status === "processing") {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 p-5 text-left flex items-start gap-3.5">
          <Loader2 className="size-5 text-blue-400 shrink-0 mt-0.5 animate-spin" />
          <div className="space-y-1">
            <h2 className="text-base font-bold text-foreground">Đã nhận thanh toán — Đang xuất kho</h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Đơn hàng <span className="font-mono font-semibold text-foreground">#{orderCode}</span> đã được thanh toán đủ. Hệ thống đang chuẩn bị tài khoản và tự động giao ngay tại trang này. Vui lòng giữ nguyên màn hình.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 space-y-3">
          <h3 className="font-semibold text-sm text-foreground">Sản phẩm trong đơn:</h3>
          <div className="space-y-2">
            {currentItems.map((item, idx) => (
              <div key={idx} className="flex items-center justify-between py-2 border-b border-border/40 last:border-0 text-xs">
                <div>
                  <span className="font-medium text-foreground block">{item.productName}</span>
                  <span className="text-muted-foreground">{item.variantName} x {item.quantity || 1}</span>
                </div>
                <span className="font-semibold text-foreground">{formatPrice(item.priceCents)}</span>
              </div>
            ))}
          </div>
        </div>

        <p className="text-center text-xs text-muted-foreground">
          Hệ thống đang tự động kiểm tra kho. Trang sẽ cập nhật ngay khi tài khoản sẵn sàng.
        </p>

        {currentItems.some((it) => /chính chủ|muse/i.test(`${it.productName} ${it.variantName}`)) && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-2.5 text-xs text-amber-200 leading-relaxed">
            <p>
              🔐 Nếu bạn đặt gói <strong>Tạo Tài Khoản Muse Chính Chủ</strong>, hệ thống cần xác nhận <strong>mã OTP 6 số gửi về Gmail</strong> hoặc hoàn tất kích hoạt thủ công. Vui lòng giữ nguyên trang này hoặc nhắn Zalo Admin để được hỗ trợ nhập OTP ngay lập tức!
            </p>
            <div>
              <a
                href={`https://zalo.me/${ZALO_PHONE}?text=${encodeURIComponent(`Chào Admin, mình cần hỗ trợ đơn Muse VIP #${orderCode} (${email})`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 px-3 py-1.5 font-semibold text-amber-100 transition-colors"
              >
                <MessageCircle className="size-3.5" />
                <span>Nhắn Zalo Admin hỗ trợ OTP</span>
              </a>
            </div>
          </div>
        )}
      </div>
    )
  }

  // CASE 5: CHỜ THANH TOÁN (PENDING) HOẶC THANH TOÁN THIẾU (PARTIALLY_PAID)
  const isPartiallyPaid = status === "partially_paid"
  const qrTransferAmount = isPartiallyPaid && remainingCents > 0 ? remainingCents : totalCents
  const currentQrUrl =
    isPartiallyPaid && remainingCents > 0
      ? generateVietQRUrl({
          bankCode: bankName,
          accountNumber,
          accountName,
          amount: qrTransferAmount,
          description: orderCode,
        })
      : qrUrl

  return (
    <div className="space-y-6">
      {/* Banner */}
      {isPartiallyPaid ? (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-1 text-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-amber-400 font-bold text-sm">
              <AlertTriangle className="size-4 shrink-0" />
              <span>Đã nhận thanh toán một phần</span>
            </div>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded border border-amber-500/30 bg-amber-500/20 text-amber-200">
              Đơn #{orderCode}
            </span>
          </div>
          <p className="text-muted-foreground leading-relaxed pt-1">
            Hệ thống đã nhận <span className="font-bold text-foreground tabular-nums">{formatPrice(totalPaid)}</span>. Số tiền còn thiếu là{" "}
            <span className="font-bold text-amber-400 tabular-nums">{formatPrice(remainingCents)}</span>. Vui lòng quét mã VietQR cập nhật bên dưới để chuyển tiếp số tiền còn lại.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="rounded-xl border border-border bg-card p-4 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <Loader2 className="size-4 text-accent animate-spin shrink-0" />
              <div>
                <span className="font-semibold text-foreground block">Đang chờ nhận chuyển khoản</span>
                <span className="text-muted-foreground text-[11px]">Hệ thống kiểm tra giao dịch tự động</span>
              </div>
            </div>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded border border-border bg-secondary text-muted-foreground">
              Đơn #{orderCode}
            </span>
          </div>

          {/* Countdown timer: 10 minutes auto-cancel */}
          <div className={`rounded-xl border p-3 flex items-center justify-between text-xs transition-colors ${
            secondsLeft <= 120
              ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
              : "border-amber-500/30 bg-amber-500/10 text-amber-300"
          }`}>
            <div className="flex items-center gap-2 font-medium">
              <Clock className={`size-4 ${secondsLeft <= 120 ? "text-rose-400 animate-pulse" : "text-amber-400"}`} />
              <span>Thời hạn giữ đơn &amp; thanh toán:</span>
            </div>
            <div className="flex items-center gap-1.5 font-mono text-xs font-bold">
              <span className={`px-2 py-0.5 rounded-md border font-mono text-sm tracking-wider font-extrabold ${
                secondsLeft <= 120
                  ? "bg-rose-500/20 border-rose-500/40 text-rose-300 animate-pulse"
                  : "bg-amber-500/20 border-amber-500/30 text-amber-300"
              }`}>
                {formatCountdown(secondsLeft)}
              </span>
            </div>
          </div>
        </div>
      )}

      {pollingError && (
        <div className="p-3 rounded-md border border-amber-500/30 bg-amber-500/10 text-amber-300 text-xs">
          Kết nối kiểm tra gián đoạn. Hệ thống vẫn đang tiếp tục thử lại...
        </div>
      )}

      {/* Payment Details Container */}
      <div className="rounded-xl border border-border bg-card p-6 space-y-5">
        <div className="text-center space-y-1">
          <h2 className="text-base font-bold text-foreground">
            {isPartiallyPaid ? "Quét mã VietQR chuyển số tiền còn thiếu" : "Quét mã VietQR để thanh toán"}
          </h2>
          <p className="text-xs text-muted-foreground">
            {isPartiallyPaid
              ? `Số tiền còn thiếu: ${formatPrice(remainingCents)}. Quét mã để thanh toán tự động.`
              : "Mở ứng dụng ngân hàng bất kỳ để quét mã và chuyển tiền chính xác."}
          </p>
        </div>

        {/* Clean, high-contrast QR wrapper - Phóng to tối đa để siêu nhạy khi quét */}
        <div className="flex justify-center">
          <div className="p-4 sm:p-5 rounded-2xl bg-white border border-border shadow-sm flex items-center justify-center">
            {qrLoaded ? (
              <Image
                src={currentQrUrl}
                alt={`Mã VietQR thanh toán cho đơn hàng ${orderCode}`}
                width={320}
                height={320}
                unoptimized
                className="w-64 h-64 sm:w-72 sm:h-72 object-contain"
                onError={() => setQrLoaded(false)}
              />
            ) : (
              <div className="w-64 h-64 sm:w-72 sm:h-72 flex flex-col items-center justify-center text-slate-800 text-xs p-3 text-center space-y-2">
                <AlertCircle className="size-6 text-amber-600" />
                <span>Không tải được ảnh QR. Vui lòng chuyển khoản theo thông tin bên dưới.</span>
              </div>
            )}
          </div>
        </div>

        {/* Transfer Metadata with Copy Actions */}
        <div className="rounded-lg border border-border bg-secondary/40 p-4 space-y-2.5 text-xs">
          {[
            {
              label: "Ngân hàng nhận",
              value: isTimoBankCode(bankName) ? "Timo by Bản Việt (BVBank)" : bankName,
              copyVal: isTimoBankCode(bankName) ? "Timo" : bankName,
              key: "bank",
            },
            { label: "Số tài khoản", value: accountNumber, copyVal: accountNumber, key: "acc" },
            { label: "Tên chủ tài khoản", value: accountName, copyVal: accountName, key: "name" },
            ...(isPartiallyPaid
              ? [
                  { label: "Tổng đơn hàng", value: formatPrice(totalCents), copyVal: totalCents.toString(), key: "origTotal" },
                  { label: "Đã thanh toán", value: formatPrice(totalPaid), copyVal: totalPaid.toString(), key: "paidAmount" },
                  { label: "Số tiền cần chuyển thêm", value: formatPrice(remainingCents), copyVal: remainingCents.toString(), key: "remainingAmount", isCode: true },
                ]
              : [
                  ...(discountCents > 0
                    ? [
                        { label: "Tạm tính", value: formatPrice(subtotalCents || totalCents), copyVal: (subtotalCents || totalCents).toString(), key: "subtotal" },
                        { label: `Mã giảm giá ${couponCode ? `(${couponCode})` : ""}`, value: `-${formatPrice(discountCents)}`, copyVal: discountCents.toString(), key: "discount" },
                      ]
                    : []),
                  { label: "Số tiền chuyển", value: formatPrice(totalCents), copyVal: totalCents.toString(), key: "amount" },
                ]),
            { label: "Nội dung chuyển khoản", value: orderCode, copyVal: orderCode, key: "code", isCode: true },
          ].map(({ label, value, copyVal, key, isCode }) => (
            <div key={key} className="flex items-center justify-between py-1 border-b border-border/40 last:border-0">
              <span className="text-muted-foreground">{label}:</span>
              <div className="flex items-center gap-2">
                <span className={`font-semibold ${isCode ? "text-accent font-bold font-mono" : key === "acc" ? "text-foreground font-mono" : "text-foreground tabular-nums"}`}>
                  {value}
                </span>
                <button
                  type="button"
                  onClick={() => copyText(copyVal, key)}
                  className="inline-flex size-8 items-center justify-center rounded-lg border border-border/70 bg-card hover:bg-secondary text-muted-foreground hover:text-foreground transition-btn shrink-0"
                  aria-label={`Sao chép ${label}`}
                >
                  {copiedKey === key ? (
                    <Check className="size-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Warning about Transfer Content */}
        <div className="p-3 rounded-md border border-border bg-secondary/30 text-xs text-muted-foreground leading-relaxed">
          <strong className="text-foreground font-semibold">Lưu ý quan trọng:</strong> Vui lòng điền đúng mã nội dung{" "}
          <span className="font-mono font-bold text-accent">{orderCode}</span> để hệ thống nhận diện giao dịch tự động.
        </div>

        {/* Manual Verification Button */}
        <div className="pt-2 space-y-2.5">
          <Button
            type="button"
            disabled={verifying}
            onClick={handleManualCheck}
            className="w-full h-12 rounded-xl bg-primary text-primary-foreground hover:bg-caramel-light font-semibold text-sm flex items-center justify-center gap-2 transition-btn cursor-pointer"
          >
            <RefreshCw className={`size-4 ${verifying ? "animate-spin" : ""}`} />
            <span>{verifying ? "Đang kiểm tra giao dịch..." : "Tôi đã chuyển tiền (Kiểm tra ngay)"}</span>
          </Button>
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground pt-0.5">
            <span>Hệ thống tự kiểm tra mỗi 3 giây.</span>
            <a
              href={`https://zalo.me/${ZALO_PHONE}?text=${encodeURIComponent(`Chào shop CapyGo, mình cần hỗ trợ đơn hàng #${orderCode}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary hover:underline font-medium shrink-0"
            >
              Cần hỗ trợ? Zalo ↗
            </a>
          </div>
        </div>
      </div>
    </div>
  )
}
