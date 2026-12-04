"use client"

import { useEffect, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { CheckCircle2, Copy, Check, AlertCircle, AlertTriangle, Loader2, Clock, ArrowLeft, RefreshCw, Zap, MessageCircle, Download } from "lucide-react"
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
  isMuseVipService?: boolean
  initialMuseJob?: {
    id: string
    status: string
    step: string
    otpError: string | null
    errorMessage: string | null
    hasBuff30B: boolean
    updatedAt: string
  } | null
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
  isMuseVipService = false,
  initialMuseJob = null,
}: OrderStatusProps) {
  const { toast } = useToast()
  const [status, setStatus] = useState(initialStatus)
  const [totalPaid, setTotalPaid] = useState(initialTotalPaid)
  const [remainingCents, setRemainingCents] = useState(
    initialRemainingCents !== undefined ? initialRemainingCents : Math.max(0, totalCents - initialTotalPaid)
  )
  const [currentItems, setCurrentItems] = useState(items)
  const [museJob, setMuseJob] = useState(initialMuseJob)
  const [otpInput, setOtpInput] = useState("")
  const [otpSubmitting, setOtpSubmitting] = useState(false)
  const [otpResending, setOtpResending] = useState(false)
  const [otpCancelling, setOtpCancelling] = useState(false)
  const [otpFeedback, setOtpFeedback] = useState<string | null>(null)
  const [otpSecondsLeft, setOtpSecondsLeft] = useState<number>(300)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [pollingError, setPollingError] = useState(false)
  const [qrLoaded, setQrLoaded] = useState(true)
  const [verifying, setVerifying] = useState(false)

  const isMuseVipOrder =
    isMuseVipService ||
    currentItems.some((it) => /chính chủ/i.test(`${it.productName} ${it.variantName}`))

  // 10-minute (600s) countdown timer
  const ORDER_TIMEOUT_SECONDS = 10 * 60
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

  const hasActiveMuseJob = Boolean(
    museJob &&
      !["completed", "need_admin", "failed", "cancelled"].includes(museJob.status)
  )

  // 5-minute OTP countdown timer while Worker is waiting for user's OTP
  useEffect(() => {
    if (!museJob || museJob.step !== "waiting_otp") return
    const calcRem = () => {
      const startMs = new Date(museJob.updatedAt).getTime()
      if (!Number.isFinite(startMs)) return 300
      const elapsed = Math.floor((Date.now() - startMs) / 1000)
      return Math.max(0, 300 - elapsed)
    }
    const initT = setTimeout(() => setOtpSecondsLeft(calcRem()), 0)
    const tick = setInterval(() => {
      setOtpSecondsLeft(calcRem())
    }, 1000)
    return () => {
      clearTimeout(initT)
      clearInterval(tick)
    }
  }, [museJob])

  // Polling check order status until paid (+ any active buff/muse job settles) or cancelled/refunded
  useEffect(() => {
    if (status === "cancelled" || status === "refunded") return
    if (status === "paid" && !hasPendingBuff && !hasActiveMuseJob) return

    const pollMs = status === "paid" ? 2500 : 3000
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
        if (data.museJob !== undefined) {
          setMuseJob(data.museJob)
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

        const stillMuseWorking = Boolean(
          data.museJob &&
            !["completed", "need_admin", "failed", "cancelled"].includes(data.museJob.status)
        )

        if (
          data.status === "cancelled" ||
          data.status === "refunded" ||
          (data.status === "paid" && !stillBuffing && !stillMuseWorking)
        ) {
          clearInterval(interval)
        }
      } catch {
        setPollingError(true)
      }
    }, pollMs)

    return () => clearInterval(interval)
  }, [orderId, status, hasPendingBuff, hasActiveMuseJob])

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

  // CASE 1: ĐÃ THANH TOÁN THÀNH CÔNG (Unified Digital Receipt Card)
  if (status === "paid") {
    return (
      <div className="max-w-3xl mx-auto space-y-3">
        <div className="rounded-2xl border border-[#24353D] bg-[#111B20] overflow-hidden shadow-[0_18px_42px_-20px_rgba(0,0,0,0.9)]">
          {/* Top Emerald Confirmation Strip */}
          <div className="border-b border-emerald-500/25 bg-emerald-500/[0.09] px-4 py-3.5 sm:px-5 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start sm:items-center gap-3">
              <div className="size-8 rounded-xl bg-emerald-500/20 border border-emerald-500/35 flex items-center justify-center shrink-0">
                <CheckCircle2 className="size-4.5 text-emerald-400" strokeWidth={2.2} />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-[#F3F6F8] leading-snug">
                  Thanh toán thành công
                </h2>
                <p className="text-[11.5px] sm:text-xs text-[#9BAAB2]">
                  Thông tin bàn giao đã được ghi nhận và lưu trực tiếp bên dưới.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => copyText(orderCode, "paid-order-code")}
              className="self-start sm:self-auto inline-flex items-center gap-1.5 font-mono text-xs font-bold text-[#F3F6F8] bg-[#0B1216] hover:bg-[#18252B] px-2.5 py-1.5 rounded-lg border border-[#24353D] cursor-pointer transition-colors shrink-0"
              title="Sao chép mã đơn"
            >
              <span>#{orderCode}</span>
              {copiedKey === "paid-order-code" ? (
                <Check className="size-3.5 text-emerald-400" />
              ) : (
                <Copy className="size-3.5 text-[#9BAAB2]" />
              )}
            </button>
          </div>

          {/* Items & Credentials / Buff Progress */}
          <div className="p-4 sm:p-5 space-y-4">
            {currentItems.map((item, idx) => {
              const serialList =
                item.serials && item.serials.length > 0
                  ? item.serials
                  : item.serial
                  ? item.serial.split("\n").filter(Boolean)
                  : []

              return (
                <div key={idx} className="space-y-3 border-b border-[#24353D]/70 pb-4 last:border-0 last:pb-0">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-semibold text-sm text-[#F3F6F8] truncate">{item.productName}</h3>
                      <p className="text-xs text-[#9BAAB2] truncate">{item.variantName}</p>
                    </div>
                    <span className="text-sm font-bold text-[#EAB067] tabular-nums shrink-0">
                      {formatPrice(item.priceCents)}
                    </span>
                  </div>

                  {/* Buff Token Muse AI Status Display */}
                  {(item.buffFulfillment || item.tokenAmountB) ? (
                    <div className="space-y-2.5 p-3.5 rounded-xl border border-[#EAB067]/30 bg-[#0B1216]">
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#24353D]">
                        <span className="text-[11px] font-bold text-[#EAB067] uppercase tracking-wider flex items-center gap-1.5">
                          <Zap className="size-3.5" />
                          <span>Tiến trình nạp Token Muse AI</span>
                        </span>
                        <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                          item.buffFulfillment?.status === 'succeeded'
                            ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                            : item.buffFulfillment?.status === 'failed' || item.buffFulfillment?.status === 'needs_review'
                            ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                            : 'bg-[#EAB067]/20 text-[#EAB067] border border-[#EAB067]/40 animate-pulse'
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
                                <div className="flex items-center justify-between text-[11px] text-[#9BAAB2]">
                                  <span>Tiến độ nạp:</span>
                                  <span className="font-mono font-bold text-[#F3F6F8]">
                                    {doneB}/{targetB}B ({pct}%)
                                  </span>
                                </div>
                                <div className="w-full h-2 rounded-full bg-[#18252B] overflow-hidden">
                                  <div
                                    className={`h-full transition-all duration-500 ${
                                      item.buffFulfillment.status === 'succeeded'
                                        ? 'bg-emerald-500'
                                        : 'bg-[#EAB067]'
                                    }`}
                                    style={{ width: `${Math.max(4, pct)}%` }}
                                  />
                                </div>
                              </>
                            )
                          })()}
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="p-2.5 rounded-lg bg-[#111B20] border border-[#24353D]">
                          <span className="text-[10.5px] text-[#9BAAB2] block">Gói nạp</span>
                          <span className="font-bold text-[#F3F6F8]">
                            {item.buffFulfillment?.tokenAmountB || item.tokenAmountB || 1}B Token
                          </span>
                        </div>
                        <div className="p-2.5 rounded-lg bg-[#111B20] border border-[#24353D] flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-[10.5px] text-[#9BAAB2] block">Mã mời</span>
                            <span className="font-mono font-bold text-[#EAB067] truncate block">
                              {item.buffFulfillment?.inviteCode || item.inviteCode || "—"}
                            </span>
                          </div>
                          {(item.buffFulfillment?.inviteCode || item.inviteCode) && (
                            <button
                              type="button"
                              onClick={() =>
                                copyText(item.buffFulfillment?.inviteCode || item.inviteCode || "", `invite-${idx}`)
                              }
                              className="p-1.5 rounded-md hover:bg-[#18252B] text-[#9BAAB2] hover:text-white shrink-0 cursor-pointer"
                              aria-label="Sao chép mã mời"
                            >
                              {copiedKey === `invite-${idx}` ? (
                                <Check className="size-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="size-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      {item.buffFulfillment?.providerOrderCode && (
                        <div className="flex items-center justify-between text-[11px] text-[#9BAAB2]">
                          <span>Mã vận đơn đại lý:</span>
                          <span className="font-mono text-[#F3F6F8] font-medium truncate max-w-[240px]">
                            #{item.buffFulfillment.providerOrderCode}
                          </span>
                        </div>
                      )}

                      {item.buffFulfillment?.status === 'succeeded' ? (
                        <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-300 leading-relaxed">
                          <p>✓ Lệnh nạp token đã hoàn tất. Mở tài khoản Muse AI để kiểm tra số dư!</p>
                          {item.buffFulfillment.buffNote && (
                            <p className="mt-1 text-emerald-200 font-medium">{item.buffFulfillment.buffNote}</p>
                          )}
                        </div>
                      ) : item.buffFulfillment?.status === 'needs_review' || item.buffFulfillment?.status === 'failed' ? (
                        <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs text-rose-300 space-y-1.5">
                          <p>⚠ {item.buffFulfillment.errorMessage || "Đơn nạp cần kiểm tra thêm từ Admin."}</p>
                          <a
                            href={`https://zalo.me/${ZALO_PHONE}?text=${encodeURIComponent(`Chào shop CapyGo, đơn Buff Muse #${orderCode} cần hỗ trợ kiểm tra bù.`)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 font-semibold text-[#EAB067] hover:underline"
                          >
                            <MessageCircle className="size-3.5" />
                            <span>Nhắn Zalo hỗ trợ ngay ↗</span>
                          </a>
                        </div>
                      ) : item.buffFulfillment?.usedMethod === 'manual_queue' ? (
                        <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 leading-relaxed space-y-1">
                          <p>⏳ Đã tiếp nhận đơn vào hàng chờ (dự kiến <strong>5–10 phút</strong>). Nếu quá 10 phút chưa cộng Token, hãy nhắn Admin.</p>
                          <a
                            href={`https://zalo.me/${ZALO_PHONE}?text=${encodeURIComponent(`Chào shop CapyGo, mình vừa đặt đơn Buff Muse #${orderCode} (Mã mời: ${item.buffFulfillment?.inviteCode || item.inviteCode || ""}), nhờ shop kiểm tra giúp nhé!`)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 font-semibold text-amber-300 hover:underline"
                          >
                            <MessageCircle className="size-3.5" />
                            <span>Nhắn Zalo Admin kiểm tra ↗</span>
                          </a>
                        </div>
                      ) : (
                        <div className="p-2.5 rounded-lg bg-[#EAB067]/10 border border-[#EAB067]/25 text-xs text-[#F3F6F8]/85 flex items-center gap-2">
                          <Loader2 className="size-3.5 text-[#EAB067] animate-spin shrink-0" />
                          <span>Hệ thống đang đẩy lệnh bơm Token tự động (tự cập nhật mỗi 3s)...</span>
                        </div>
                      )}
                    </div>
                  ) : serialList.length > 0 ? (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-[11px] font-semibold text-[#9BAAB2] uppercase tracking-wider block">
                          Thông tin tài khoản bàn giao ({serialList.length} mục)
                        </label>
                        {serialList.length > 1 && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => copyText(serialList.join("\n"), `serial-all-${idx}`)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#24353D] bg-[#18252B] hover:border-[#EAB067]/50 text-[11px] font-semibold text-[#F3F6F8] transition-colors cursor-pointer"
                            >
                              {copiedKey === `serial-all-${idx}` ? (
                                <Check className="size-3 text-emerald-400" />
                              ) : (
                                <Copy className="size-3 text-[#EAB067]" />
                              )}
                              <span>
                                {copiedKey === `serial-all-${idx}`
                                  ? "Đã copy tất cả"
                                  : `Copy tất cả (${serialList.length})`}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const blob = new Blob([serialList.join("\n") + "\n"], {
                                  type: "text/plain;charset=utf-8",
                                })
                                const url = URL.createObjectURL(blob)
                                const a = document.createElement("a")
                                a.href = url
                                a.download = `CAPYGO-${orderCode}-${serialList.length}acc.txt`
                                document.body.appendChild(a)
                                a.click()
                                document.body.removeChild(a)
                                URL.revokeObjectURL(url)
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#24353D] bg-[#18252B] hover:border-[#EAB067]/50 text-[11px] font-semibold text-[#F3F6F8] transition-colors cursor-pointer"
                            >
                              <Download className="size-3 text-[#EAB067]" />
                              <span>Tải .txt</span>
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        {serialList.map((serialContent, sIdx) => (
                          <div
                            key={sIdx}
                            className="relative rounded-xl border border-[#24353D] bg-[#0B1216] p-3 font-mono text-xs sm:text-sm text-[#F3F6F8] break-all select-all flex items-center justify-between gap-3"
                          >
                            <span>{serialContent}</span>
                            <button
                              type="button"
                              onClick={() => copyText(serialContent, `serial-${idx}-${sIdx}`)}
                              className="p-1.5 rounded-lg hover:bg-[#18252B] text-[#9BAAB2] hover:text-white transition-colors shrink-0 cursor-pointer"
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
                        <p className="text-xs text-[#9BAAB2] leading-relaxed whitespace-pre-line p-3 rounded-xl bg-[#0B1216] border border-[#24353D]">
                          <strong className="text-[#F3F6F8] block mb-0.5">Hướng dẫn kích hoạt:</strong>
                          {item.serviceInstructions}
                        </p>
                      )}
                    </div>
                  ) : museJob ? (
                    <div className="p-4 rounded-xl border border-[#24353D] bg-[#0B1216] space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#F3F6F8] flex items-center gap-1.5">
                          <Loader2
                            className={`size-3.5 text-primary ${
                              ["completed", "need_admin", "failed", "cancelled"].includes(museJob.status)
                                ? "hidden"
                                : "animate-spin"
                            }`}
                          />
                          <span>Tiến trình tạo tài khoản Muse chính chủ</span>
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            museJob.status === "completed"
                              ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                              : museJob.status === "cancelled"
                              ? "bg-muted text-muted-foreground border border-border"
                              : museJob.status === "need_admin" || museJob.status === "failed"
                              ? "bg-rose-500/15 text-rose-400 border border-rose-500/30"
                              : museJob.step === "waiting_otp"
                              ? "bg-amber-500/15 text-amber-300 border border-amber-500/35"
                              : "bg-sky-500/15 text-sky-300 border border-sky-500/30"
                          }`}
                        >
                          {museJob.status === "completed"
                            ? "Hoàn tất"
                            : museJob.status === "cancelled"
                            ? "Đã hủy"
                            : museJob.status === "need_admin" || museJob.status === "failed"
                            ? "Cần hỗ trợ"
                            : museJob.step === "waiting_otp"
                            ? `Chờ OTP · ${formatCountdown(otpSecondsLeft)}`
                            : museJob.step === "otp_submitted" || museJob.step === "completing"
                            ? "Đang hoàn tất"
                            : "Đang xử lý"}
                        </span>
                      </div>

                      {/* 4-step visual progress */}
                      <div className="grid grid-cols-4 gap-1.5 text-[10px]">
                        {[
                          { key: "queued", label: "1. Nhận đơn" },
                          { key: "opening_muse", label: "2. Khởi tạo" },
                          { key: "waiting_otp", label: "3. Nhập OTP" },
                          { key: "completed", label: "4. Hoàn tất" },
                        ].map((s) => {
                          const stepOrder = ["queued", "opening_muse", "waiting_otp", "otp_submitted", "completing", "completed"]
                          const curIdx = stepOrder.indexOf(museJob.step)
                          const targetIdx = stepOrder.indexOf(s.key)
                          const isDone = museJob.status === "completed" || curIdx > targetIdx
                          const isCurrent = !["completed", "need_admin", "failed", "cancelled"].includes(museJob.status) && curIdx === targetIdx
                          return (
                            <div
                              key={s.key}
                              className={`rounded-lg px-2 py-1.5 text-center font-semibold border ${
                                isDone
                                  ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                                  : isCurrent
                                  ? "bg-primary/15 border-primary/40 text-primary"
                                  : "bg-[#111B20] border-[#24353D] text-[#788891]"
                              }`}
                            >
                              {s.label}
                            </div>
                          )
                        })}
                      </div>

                      {/* OTP input when Worker reaches Muse OTP screen */}
                      {museJob.step === "waiting_otp" && (
                        <div className="p-3.5 rounded-xl border border-amber-500/35 bg-amber-500/10 space-y-2.5">
                          <p className="text-xs text-amber-100 leading-relaxed">
                            Đã gửi mã OTP về Gmail của bạn (<strong className="text-white">{email}</strong>)! Vui lòng mở Gmail (kiểm tra cả mục Quảng cáo / Thư rác) và nhập <strong>mã OTP 6 số</strong> tại đây:
                          </p>

                          {(museJob.otpError || otpFeedback) && (
                            <p
                              className={`text-xs font-medium ${
                                museJob.otpError ? "text-rose-400" : "text-emerald-300"
                              }`}
                            >
                              {museJob.otpError || otpFeedback}
                            </p>
                          )}

                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              value={otpInput}
                              onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, "").slice(0, 6))}
                              placeholder="Nhập 6 số OTP..."
                              className="flex-1 h-10 px-3 rounded-lg bg-[#0B1216] border border-[#24353D] text-white font-mono text-base tracking-[0.3em] text-center focus:outline-none focus:border-primary"
                            />
                            <button
                              type="button"
                              disabled={otpSubmitting || otpInput.length !== 6}
                              onClick={async () => {
                                setOtpSubmitting(true)
                                setOtpFeedback(null)
                                try {
                                  const res = await fetch(`/api/orders/${orderId}/otp`, {
                                    method: "POST",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({ action: "submit", otp: otpInput }),
                                  })
                                  const data = await res.json()
                                  if (!res.ok) {
                                    toast({ title: "Lỗi gửi OTP", description: data.error || "Vui lòng thử lại.", variant: "destructive" })
                                  } else {
                                    setOtpFeedback(data.message || "Đã gửi OTP, đang hoàn tất...")
                                    setOtpInput("")
                                    setMuseJob((prev) =>
                                      prev ? { ...prev, step: "otp_submitted", status: "otp_submitted", otpError: null } : prev
                                    )
                                  }
                                } catch {
                                  toast({ title: "Lỗi kết nối", description: "Không thể gửi OTP lúc này.", variant: "destructive" })
                                } finally {
                                  setOtpSubmitting(false)
                                }
                              }}
                              className="h-10 px-4 rounded-lg bg-primary text-[#0c1517] font-bold text-xs hover:bg-primary/90 disabled:opacity-50 cursor-pointer shrink-0"
                            >
                              {otpSubmitting ? "Đang gửi..." : "Xác nhận OTP & Tạo tài khoản"}
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9BAAB2]">
                            <span>
                              Tự hủy sau <strong className="text-amber-300 font-mono">{formatCountdown(otpSecondsLeft)}</strong> nếu không nhập OTP.
                            </span>
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                disabled={otpResending || otpCancelling}
                                onClick={async () => {
                                  setOtpResending(true)
                                  try {
                                    const res = await fetch(`/api/orders/${orderId}/otp`, {
                                      method: "POST",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({ action: "resend" }),
                                    })
                                    const data = await res.json()
                                    if (res.ok) {
                                      setOtpFeedback(data.message || "Đã yêu cầu gửi lại mã OTP mới.")
                                    }
                                  } finally {
                                    setOtpResending(false)
                                  }
                                }}
                                className="text-primary hover:underline font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {otpResending ? "Đang gửi lại..." : "Gửi lại mã OTP"}
                              </button>

                              <button
                                type="button"
                                disabled={otpCancelling || otpSubmitting}
                                onClick={async () => {
                                  setOtpCancelling(true)
                                  try {
                                    const res = await fetch(`/api/orders/${orderId}/otp`, {
                                      method: "POST",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({ action: "cancel" }),
                                    })
                                    const data = await res.json()
                                    if (res.ok) {
                                      setMuseJob((prev) =>
                                        prev
                                          ? {
                                              ...prev,
                                              status: "cancelled",
                                              step: "cancelled",
                                              errorMessage: "Khách hàng đã hủy phiên nhập OTP.",
                                            }
                                          : prev
                                      )
                                      if (data.orderCancelled) {
                                        setStatus("cancelled")
                                      }
                                    }
                                  } finally {
                                    setOtpCancelling(false)
                                  }
                                }}
                                className="text-rose-400 hover:underline font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {otpCancelling ? "Đang hủy..." : "Hủy & Quay lại"}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      {museJob.step !== "waiting_otp" &&
                        !["completed", "need_admin", "failed", "cancelled"].includes(museJob.status) && (
                          <p className="text-xs text-[#9BAAB2]">
                            {museJob.step === "queued"
                              ? "Đơn hàng đã được tiếp nhận. Hệ thống đang chuẩn bị khởi tạo tài khoản..."
                              : museJob.step === "opening_muse"
                              ? "Đang tạo Muse trên Gmail của bạn..."
                              : "Đã nhận mã OTP! Hệ thống đang hoàn tất kích hoạt tài khoản cho bạn..."}
                          </p>
                        )}

                      {museJob.status === "cancelled" && (
                        <div className="p-3 rounded-xl border border-border bg-[#111B20] text-xs text-[#9BAAB2] space-y-2">
                          <p>{museJob.errorMessage || "Phiên tạo tài khoản đã hủy do hết 5 phút chờ OTP hoặc đã quay lại."}</p>
                          <div className="flex flex-wrap gap-2">
                            <Link
                              href="/muse-vip"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-[#0c1517] font-bold text-xs"
                            >
                              Tạo đơn mới
                            </Link>
                            {totalCents > 0 && (
                              <a
                                href={`https://zalo.me/${ZALO_PHONE}?text=${encodeURIComponent(`Chào shop CapyGo, đơn #${orderCode} (${email}) hết giờ chờ OTP, nhờ hỗ trợ tạo lại.`)}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-white font-semibold text-xs"
                              >
                                Nhắn Zalo Admin
                              </a>
                            )}
                          </div>
                        </div>
                      )}

                      {(museJob.status === "need_admin" || museJob.status === "failed") && (
                        <div
                          className={`p-3.5 rounded-xl border text-xs space-y-2.5 ${
                            museJob.step === "meta_linked_warning" ||
                            museJob.step === "account_creation_blocked"
                              ? "border-amber-500/40 bg-amber-500/10 text-amber-100"
                              : "border-rose-500/30 bg-rose-500/10 text-rose-200"
                          }`}
                        >
                          <div className="font-bold text-sm flex items-center gap-2">
                            <AlertCircle className="size-4 shrink-0" />
                            <span>
                              {museJob.step === "meta_linked_warning"
                                ? "Cảnh báo: Gmail đang liên kết nhiều tài khoản Meta"
                                : museJob.step === "account_creation_blocked"
                                ? "Meta từ chối tạo tài khoản mới cho email này"
                                : museJob.step === "otp_locked"
                                ? "Tạm khóa xác thực do nhập sai OTP nhiều lần"
                                : museJob.step === "access_limited"
                                ? "Tài khoản / IP bị giới hạn quyền truy cập Muse"
                                : museJob.step === "invalid_email"
                                ? "Email không hợp lệ trên Muse.ai"
                                : "Cần kiểm tra lại phiên tạo tài khoản"}
                            </span>
                          </div>
                          <p className="leading-relaxed">
                            {museJob.errorMessage ||
                              "⚠ Hệ thống đang xử lý chậm hoặc cần hỗ trợ thêm. Vui lòng nhắn Zalo Admin để hoàn tất ngay trong 1 phút."}
                          </p>
                          <div className="flex flex-wrap gap-2 pt-0.5">
                            <Link
                              href="/muse-vip"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-[#0c1517] font-bold text-xs"
                            >
                              Đổi Gmail trắng khác
                            </Link>
                            <a
                              href={`https://zalo.me/${ZALO_PHONE}?text=${encodeURIComponent(
                                `Chào shop CapyGo, đơn #${orderCode} (${email}) báo lỗi: ${museJob.errorMessage || museJob.step}. Nhờ hỗ trợ đổi Gmail/tạo lại giúp mình.`
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/20 text-white font-semibold text-xs"
                            >
                              Nhắn Zalo Admin hỗ trợ
                            </a>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200 leading-relaxed">
                      {isMuseVipOrder
                        ? `✓ Đơn hàng đã được tiếp nhận! Vui lòng kiểm tra hộp thư Gmail (${email}) — kể cả mục Thư rác / Quảng cáo — để nhập mã OTP và kích hoạt tài khoản.`
                        : "Tài khoản đang được chuẩn bị và sẽ cập nhật tại đây trong vài phút."}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {/* Unified Receipt Footer */}
          <div className="border-t border-[#24353D] bg-[#0B1216]/85 px-4 py-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs">
              {discountCents > 0 && (
                <span className="text-[#9BAAB2]">
                  Tạm tính: <span className="tabular-nums text-[#F3F6F8]">{formatPrice(subtotalCents || totalCents)}</span>{" "}
                  · Giảm: <span className="tabular-nums text-emerald-400">−{formatPrice(discountCents)}</span>
                </span>
              )}
              <span className="font-bold text-sm text-[#F3F6F8]">
                Đã thanh toán:{" "}
                <span className="text-emerald-400 tabular-nums">{formatPrice(totalCents)}</span>
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Link
                href="/lookup"
                className="inline-flex items-center justify-center h-8 px-3 rounded-lg border border-[#24353D] bg-[#111B20] hover:bg-[#18252B] text-xs font-medium text-[#9BAAB2] hover:text-white transition-colors"
              >
                Tra cứu đơn
              </Link>
              <Link
                href="/"
                className="inline-flex items-center justify-center h-8 px-3.5 rounded-lg bg-[#EAB067] hover:bg-[#F4C483] text-xs font-bold text-[#0E161B] transition-colors"
              >
                Mua thêm gói
              </Link>
            </div>
          </div>
        </div>

        <p className="text-center text-[11.5px] text-[#9BAAB2]">
          {email && !email.endsWith("@capygo.local") ? (
            <>
              Bạn có thể lưu lại đường dẫn này hoặc kiểm tra email{" "}
              <span className="font-medium text-[#F3F6F8]">{email}</span> để xem lại đơn bất kỳ lúc nào.
            </>
          ) : (
            <>Bạn có thể lưu lại đường dẫn này hoặc sao chép mã đơn #{orderCode} để tra cứu lại bất kỳ lúc nào.</>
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
              Đơn hàng <span className="font-mono font-semibold text-foreground">#{orderCode}</span> đã tự động bị hủy do quá thời gian chờ thanh toán 10 phút.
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

        {isMuseVipOrder && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-2 text-xs text-emerald-200 leading-relaxed">
            <p>
              ✓ <strong>Đơn hàng thành công!</strong> Vui lòng kiểm tra hộp thư Gmail{" "}
              <strong className="text-white">{email}</strong> (kể cả mục Thư rác / Quảng cáo) để mở link xác nhận OTP và kích hoạt tài khoản.
            </p>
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
    <div className="space-y-3 sm:space-y-4">
      {/* Compact Top Status + 10-Minute Countdown Bar */}
      {isPartiallyPaid ? (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 space-y-1 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-400 font-bold text-xs sm:text-sm">
              <AlertTriangle className="size-4 shrink-0" />
              <span>Đã nhận thanh toán một phần</span>
            </div>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded border border-amber-500/30 bg-amber-500/20 text-amber-200 shrink-0">
              Đơn #{orderCode}
            </span>
          </div>
          <p className="text-muted-foreground leading-relaxed">
            Đã nhận <span className="font-bold text-foreground tabular-nums">{formatPrice(totalPaid)}</span> · Còn thiếu{" "}
            <span className="font-bold text-amber-400 tabular-nums">{formatPrice(remainingCents)}</span>. Quét mã VietQR bên dưới để chuyển tiếp phần còn lại.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-[#24353D] bg-[#111B20] px-3.5 py-2.5 sm:px-4 sm:py-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <Loader2 className="size-4 text-[#EAB067] animate-spin shrink-0" />
            <div className="min-w-0">
              <span className="font-semibold text-[#F3F6F8] block truncate">Đang chờ nhận chuyển khoản</span>
              <span className="text-[#9BAAB2] text-[11px]">Tự động kiểm tra giao dịch mỗi 3 giây</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <span className="text-[11px] font-mono px-2 py-1 rounded-lg border border-[#24353D] bg-[#0B1216] text-[#9BAAB2]">
              #{orderCode}
            </span>
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono text-xs font-extrabold ${
                secondsLeft <= 120
                  ? "bg-rose-500/15 border-rose-500/40 text-rose-300 animate-pulse"
                  : "bg-[#EAB067]/15 border-[#EAB067]/35 text-[#EAB067]"
              }`}
              title="Thời hạn giữ đơn & thanh toán (10 phút)"
            >
              <Clock className="size-3.5 shrink-0" />
              <span>{formatCountdown(secondsLeft)}</span>
            </div>
          </div>
        </div>
      )}

      {pollingError && (
        <div className="p-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-300 text-xs">
          Kết nối kiểm tra gián đoạn. Hệ thống vẫn đang tiếp tục thử lại...
        </div>
      )}

      {/* Sample 1: Split Checkout Dock (2 columns on desktop, compact 1 screen) */}
      <div className="rounded-2xl border border-[#24353D] bg-[#111B20] p-4 sm:p-5 shadow-[0_18px_42px_-20px_rgba(0,0,0,0.9)]">
        <div className="grid gap-5 md:grid-cols-12 md:items-center">
          {/* Left Column: Crisp Compact QR */}
          <div className="md:col-span-5 flex flex-col items-center text-center space-y-2.5 md:border-r md:border-[#24353D] md:pr-5">
            <div className="space-y-0.5">
              <h2 className="text-sm sm:text-base font-bold text-[#F3F6F8]">
                {isPartiallyPaid ? "Quét VietQR phần còn thiếu" : "Quét mã VietQR"}
              </h2>
              <p className="text-[11.5px] text-[#9BAAB2]">
                Mở app ngân hàng bất kỳ để quét
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-white border border-[#24353D] shadow-sm flex items-center justify-center">
              {qrLoaded ? (
                <Image
                  src={currentQrUrl}
                  alt={`Mã VietQR thanh toán cho đơn hàng ${orderCode}`}
                  width={260}
                  height={260}
                  unoptimized
                  className="w-44 h-44 sm:w-48 sm:h-48 object-contain"
                  onError={() => setQrLoaded(false)}
                />
              ) : (
                <div className="w-44 h-44 sm:w-48 sm:h-48 flex flex-col items-center justify-center text-slate-800 text-xs p-3 text-center space-y-2">
                  <AlertCircle className="size-6 text-amber-600" />
                  <span>Không tải được ảnh QR. Vui lòng chuyển khoản theo thông tin bên cạnh.</span>
                </div>
              )}
            </div>

            <span className="text-[11px] font-medium text-[#EAB067] tabular-nums">
              Số tiền: {formatPrice(isPartiallyPaid ? remainingCents : totalCents)}
            </span>
          </div>

          {/* Right Column: Transfer Metadata + Warning + Verify CTA */}
          <div className="md:col-span-7 space-y-3">
            <div className="rounded-xl border border-[#24353D] bg-[#0B1216] px-3.5 py-2 divide-y divide-[#24353D]/60 text-xs">
              {[
                {
                  label: "Ngân hàng",
                  value: isTimoBankCode(bankName) ? "Timo by Bản Việt (BVBank)" : bankName,
                  copyVal: isTimoBankCode(bankName) ? "Timo" : bankName,
                  key: "bank",
                },
                { label: "Số tài khoản", value: accountNumber, copyVal: accountNumber, key: "acc" },
                { label: "Chủ tài khoản", value: accountName, copyVal: accountName, key: "name" },
                ...(isPartiallyPaid
                  ? [
                      { label: "Đã thanh toán", value: formatPrice(totalPaid), copyVal: totalPaid.toString(), key: "paidAmount" },
                      { label: "Cần chuyển thêm", value: formatPrice(remainingCents), copyVal: remainingCents.toString(), key: "remainingAmount", isCode: true },
                    ]
                  : [
                      ...(discountCents > 0
                        ? [
                            { label: `Giảm giá ${couponCode ? `(${couponCode})` : ""}`, value: `-${formatPrice(discountCents)}`, copyVal: discountCents.toString(), key: "discount" },
                          ]
                        : []),
                      { label: "Số tiền chuyển", value: formatPrice(totalCents), copyVal: totalCents.toString(), key: "amount" },
                    ]),
                { label: "Nội dung CK", value: orderCode, copyVal: orderCode, key: "code", isCode: true },
              ].map(({ label, value, copyVal, key, isCode }) => (
                <div key={key} className="flex items-center justify-between py-2 gap-2">
                  <span className="text-[#9BAAB2] shrink-0">{label}:</span>
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`font-semibold truncate ${isCode ? "text-[#EAB067] font-bold font-mono" : key === "acc" ? "text-[#F3F6F8] font-mono" : "text-[#F3F6F8] tabular-nums"}`}>
                      {value}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText(copyVal, key)}
                      className="inline-flex size-7 items-center justify-center rounded-lg border border-[#24353D] bg-[#111B20] hover:bg-[#18252B] text-[#9BAAB2] hover:text-white transition-btn shrink-0 cursor-pointer"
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

            <div className="px-3 py-2 rounded-xl border border-[#EAB067]/25 bg-[#EAB067]/[0.07] text-[11.5px] text-[#9BAAB2] leading-relaxed">
              <strong className="text-[#F3F6F8] font-semibold">Lưu ý:</strong> Điền đúng nội dung{" "}
              <span className="font-mono font-bold text-[#EAB067]">{orderCode}</span> để hệ thống duyệt tự động.
            </div>

            <div className="space-y-2 pt-0.5">
              <Button
                type="button"
                disabled={verifying}
                onClick={handleManualCheck}
                className="w-full h-11 rounded-xl bg-[#EAB067] text-[#0E161B] hover:bg-[#F4C483] font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-btn cursor-pointer shadow-[0_8px_22px_-8px_rgba(234,176,103,0.55)]"
              >
                <RefreshCw className={`size-4 ${verifying ? "animate-spin" : ""}`} />
                <span>{verifying ? "Đang kiểm tra giao dịch..." : "Tôi đã chuyển tiền (Kiểm tra ngay)"}</span>
              </Button>
              <div className="flex items-center justify-between gap-2 text-[11.5px] text-[#9BAAB2]">
                <span>Giữ đơn tự động trong 10 phút.</span>
                <a
                  href={`https://zalo.me/${ZALO_PHONE}?text=${encodeURIComponent(`Chào shop CapyGo, mình cần hỗ trợ đơn hàng #${orderCode}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#EAB067] hover:underline font-medium shrink-0"
                >
                  Cần hỗ trợ? Zalo ↗
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
