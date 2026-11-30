"use client"

import { useState, useRef } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  Sparkles,
  Check,
  ShieldCheck,
  Mail,
  AlertCircle,
  Loader2,
  ArrowRight,
  Minus,
  Plus,
  KeyRound,
  Info,
} from "lucide-react"
import { formatPrice } from "@/lib/utils"
import { useToast } from "@/hooks/use-toast"
import type { MuseVipPackageConfig } from "@/lib/muse-vip-config"

interface MuseVipClientProps {
  isEnabled: boolean
  productName: string
  packages: MuseVipPackageConfig[]
}

function makeClientOrderKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }
  return `vip_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`
}

export function MuseVipClient({
  isEnabled,
  productName,
  packages,
}: MuseVipClientProps) {
  const router = useRouter()
  const { toast } = useToast()

  const [selectedKey, setSelectedKey] = useState<string>(packages[0]?.key || "")
  const [quantity, setQuantity] = useState<number>(1)
  const [email, setEmail] = useState("")
  const [note, setNote] = useState("")
  const [consentAccepted, setConsentAccepted] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const idempotencyKeyRef = useRef<string>("")
  const submittingRef = useRef(false)

  const selectedPackage = packages.find((p) => p.key === selectedKey) || packages[0] || null
  const isBlocked = !isEnabled || packages.length === 0 || !selectedPackage || !selectedPackage.variantId

  const handleSelectPackage = (pkg: MuseVipPackageConfig) => {
    setSelectedKey(pkg.key)
    setSubmitError(null)
    if (pkg.deliveryMode === "service") {
      setQuantity(1)
    } else {
      const maxQ = pkg.maxQuantity ?? 20
      setQuantity((q) => Math.max(pkg.minQuantity || 1, Math.min(maxQ, q)))
    }
  }

  const maxAllowedQty =
    selectedPackage?.deliveryMode === "service"
      ? 1
      : selectedPackage?.maxQuantity ?? 20
  const minAllowedQty = selectedPackage?.minQuantity ?? 1
  const effectiveQty = Math.max(minAllowedQty, Math.min(maxAllowedQty, quantity))
  const totalCents = selectedPackage ? selectedPackage.priceCents * effectiveQty : 0

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isBlocked || submittingRef.current || !selectedPackage?.variantId) return

    const trimmedEmail = email.trim()
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setSubmitError(
        selectedPackage.requiresCustomerGmail
          ? "Vui lòng nhập chính xác địa chỉ Gmail để tạo tài khoản chính chủ."
          : "Vui lòng nhập địa chỉ Email hợp lệ để nhận thông tin đơn hàng."
      )
      return
    }

    if (!consentAccepted) {
      setSubmitError("Vui lòng tích đồng ý với điều khoản dịch vụ trước khi tạo đơn.")
      return
    }

    setSubmitError(null)
    setSubmitting(true)
    submittingRef.current = true

    try {
      if (!idempotencyKeyRef.current) idempotencyKeyRef.current = makeClientOrderKey()
      const postOrder = () =>
        fetch("/api/muse-vip/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            variantId: selectedPackage.variantId,
            quantity: effectiveQty,
            email: trimmedEmail,
            note: note.trim(),
            consentAccepted,
            idempotencyKey: idempotencyKeyRef.current,
          }),
        })

      let res = await postOrder()
      let data = await res.json().catch(() => ({}))
      if (res.status === 409 && data.code === "IDEMPOTENCY_STALE") {
        idempotencyKeyRef.current = makeClientOrderKey()
        res = await postOrder()
        data = await res.json().catch(() => ({}))
      }
      if (!res.ok) {
        if (res.status >= 400 && res.status < 500) idempotencyKeyRef.current = ""
        const msg = data.error || "Không thể tạo đơn hàng lúc này. Vui lòng thử lại."
        setSubmitError(msg)
        toast({ title: "Tạo đơn thất bại", description: msg, variant: "destructive" })
        return
      }

      idempotencyKeyRef.current = ""
      router.push(`/order/${data.id}?token=${encodeURIComponent(data.accessToken || "")}`)
    } catch {
      const msg = "Lỗi kết nối máy chủ. Vui lòng kiểm tra mạng và thử lại."
      setSubmitError(msg)
      toast({ title: "Lỗi kết nối", description: msg, variant: "destructive" })
    } finally {
      setSubmitting(false)
      submittingRef.current = false
    }
  }

  if (!selectedPackage) {
    return (
      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 text-center space-y-2">
        <AlertCircle className="size-8 text-amber-400 mx-auto" />
        <h2 className="text-base font-bold text-foreground">{productName} tạm thời chưa có gói khả dụng</h2>
        <p className="text-xs text-muted-foreground max-w-md mx-auto">
          Chưa có gói Tạo Tài Khoản Chính Chủ nào được bật trong quản trị. Vui lòng quay lại sau ít phút.
        </p>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {isBlocked && (
        <div className="lg:col-span-12 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3.5 sm:p-4 flex items-start gap-2.5 text-xs text-amber-200 leading-relaxed">
          <AlertCircle className="size-4 text-amber-300 shrink-0 mt-0.5" />
          <div>
            <strong>Dịch vụ Tạo Tài Khoản Muse Chính Chủ đang tạm bảo trì.</strong> Bạn vẫn có thể xem trước các gói bên dưới hoặc chuyển sang{" "}
            <Link href="/buff-muse" className="underline font-semibold text-amber-100 hover:text-white">
              Buff Token Muse AI
            </Link>{" "}
            để nạp token cho tài khoản có sẵn.
          </div>
        </div>
      )}
      {/* Left column: Packages + Email */}
      <div className="lg:col-span-7 space-y-4">
        <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm sm:text-base font-bold text-foreground flex items-center gap-2">
              <Sparkles className="size-4 text-primary" />
              <span>1. Chọn gói Muse AI</span>
            </h2>
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
              {isBlocked ? `${packages.length} gói tham khảo` : `${packages.length} gói khả dụng`}
            </span>
          </div>

          <div className="space-y-2.5">
            {packages.map((pkg) => {
              const isSelected = selectedPackage.key === pkg.key
              const hasStrike =
                pkg.compareAtPriceCents !== null && pkg.compareAtPriceCents > pkg.priceCents

              return (
                <button
                  key={pkg.key}
                  type="button"
                  onClick={() => handleSelectPackage(pkg)}
                  className={`w-full text-left rounded-xl border p-3.5 sm:p-4 transition-all cursor-pointer ${
                    isSelected
                      ? "border-primary bg-primary/10 shadow-[0_0_0_1px_rgba(230,166,111,0.35)]"
                      : "border-border/80 bg-background/40 hover:border-border hover:bg-secondary/40"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-foreground">{pkg.name}</span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                            pkg.deliveryMode === "serials"
                              ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                              : "bg-sky-500/10 text-sky-300 border-sky-500/30"
                          }`}
                        >
                          {pkg.badge}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {pkg.description}
                      </p>
                    </div>

                    <div className="text-right shrink-0 space-y-0.5">
                      <div className="text-sm sm:text-base font-bold text-primary tabular-nums">
                        {formatPrice(pkg.priceCents)}
                      </div>
                      {hasStrike && pkg.compareAtPriceCents && (
                        <div className="text-[11px] text-muted-foreground line-through tabular-nums">
                          {formatPrice(pkg.compareAtPriceCents)}
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        {/* Customer Email & Quantity */}
        <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4">
          <h2 className="text-sm sm:text-base font-bold text-foreground flex items-center gap-2">
            <Mail className="size-4 text-primary" />
            <span>
              {selectedPackage.requiresCustomerGmail
                ? "2. Nhập Gmail chính chủ & Thông tin nhận đơn"
                : "2. Thông tin nhận tài khoản & Số lượng"}
            </span>
          </h2>

          {selectedPackage.requiresCustomerGmail && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200 flex items-start gap-2.5 leading-relaxed">
              <KeyRound className="size-4 text-amber-300 shrink-0 mt-0.5" />
              <div>
                Gói <strong>Tạo Tài Khoản Chính Chủ</strong> đăng ký trực tiếp trên Gmail của bạn (giới hạn <strong>1 tài khoản / đơn</strong>) và cần bước xác thực <strong>OTP 6 số</strong> gửi về hộp thư Gmail sau khi thanh toán.
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="muse-vip-email" className="text-xs font-medium text-foreground block">
              {selectedPackage.requiresCustomerGmail
                ? "Gmail dùng để tạo tài khoản Muse AI *"
                : "Email nhận & tra cứu đơn hàng *"}
            </label>
            <input
              id="muse-vip-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={
                selectedPackage.requiresCustomerGmail
                  ? "tenban@gmail.com"
                  : "email@gmail.com"
              }
              className="w-full h-11 rounded-xl border border-border bg-background px-3.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground block">Số lượng</label>
              <div className="flex items-center h-11 rounded-xl border border-border bg-background overflow-hidden">
                <button
                  type="button"
                  disabled={effectiveQty <= minAllowedQty || maxAllowedQty === 1}
                  onClick={() => setQuantity((q) => Math.max(minAllowedQty, q - 1))}
                  className="h-full px-3.5 text-muted-foreground hover:text-foreground hover:bg-secondary/50 disabled:opacity-40 cursor-pointer"
                  aria-label="Giảm số lượng"
                >
                  <Minus className="size-3.5" />
                </button>
                <div className="flex-1 text-center text-sm font-bold tabular-nums">
                  {effectiveQty}
                </div>
                <button
                  type="button"
                  disabled={effectiveQty >= maxAllowedQty || maxAllowedQty === 1}
                  onClick={() => setQuantity((q) => Math.min(maxAllowedQty, q + 1))}
                  className="h-full px-3.5 text-muted-foreground hover:text-foreground hover:bg-secondary/50 disabled:opacity-40 cursor-pointer"
                  aria-label="Tăng số lượng"
                >
                  <Plus className="size-3.5" />
                </button>
              </div>
              {maxAllowedQty === 1 && (
                <p className="text-[11px] text-muted-foreground">
                  Mỗi đơn tạo tài khoản chính chủ áp dụng 1 suất.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="muse-vip-note" className="text-xs font-medium text-foreground block">
                Ghi chú thêm (tùy chọn)
              </label>
              <input
                id="muse-vip-note"
                type="text"
                maxLength={180}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="VD: SĐT/Zalo liên hệ nhanh khi có OTP..."
                className="w-full h-11 rounded-xl border border-border bg-background px-3.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-primary/50"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Right column: Checkout Summary */}
      <div className="lg:col-span-5 space-y-4 lg:sticky lg:top-6">
        <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4">
          <h2 className="text-sm sm:text-base font-bold text-foreground">Tóm tắt đơn hàng</h2>

          <div className="space-y-2.5 text-xs border-b border-border/60 pb-3.5">
            <div className="flex items-start justify-between gap-2">
              <span className="text-muted-foreground">Gói đã chọn:</span>
              <span className="font-semibold text-foreground text-right">{selectedPackage.name}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Đơn giá:</span>
              <span className="font-medium text-foreground tabular-nums">
                {formatPrice(selectedPackage.priceCents)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Số lượng:</span>
              <span className="font-medium text-foreground tabular-nums">x{effectiveQty}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Hình thức giao:</span>
              <span className="font-medium text-emerald-400">
                {selectedPackage.deliveryMode === "serials"
                  ? "Tự động ngay sau thanh toán"
                  : "Kích hoạt theo Gmail khách"}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-foreground">Tổng thanh toán</span>
            <span className="text-xl font-bold text-primary tabular-nums">
              {formatPrice(totalCents)}
            </span>
          </div>

          <label className="flex items-start gap-2.5 text-xs text-muted-foreground cursor-pointer select-none">
            <span className="relative mt-0.5 flex items-center justify-center">
              <input
                type="checkbox"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                className="peer sr-only"
              />
              <span className="size-4 rounded border border-border bg-background peer-checked:bg-primary peer-checked:border-primary flex items-center justify-center transition-colors">
                {consentAccepted && <Check className="size-3 text-primary-foreground" strokeWidth={3} />}
              </span>
            </span>
            <span>
              Tôi đã kiểm tra đúng gói sản phẩm và địa chỉ Email trước khi quét VietQR thanh toán.
            </span>
          </label>

          {submitError && (
            <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || isBlocked}
            className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-bold text-sm hover:bg-caramel-light transition-btn flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                <span>Đang tạo mã VietQR...</span>
              </>
            ) : isBlocked ? (
              <span>Tạm ngưng nhận đơn</span>
            ) : (
              <>
                <span>Thanh toán VietQR ngay</span>
                <ArrowRight className="size-4" />
              </>
            )}
          </button>

          <div className="pt-1 flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
            <ShieldCheck className="size-3.5 text-emerald-400" />
            <span>Tự động xác nhận chuyển khoản 24/7 qua VietQR</span>
          </div>
        </div>

        <div className="rounded-xl border border-border/70 bg-secondary/20 p-3.5 text-[11px] text-muted-foreground flex items-start gap-2 leading-relaxed">
          <Info className="size-4 text-primary shrink-0 mt-0.5" />
          <span>
            Tất cả gói <strong>Tạo Tài Khoản Chính Chủ</strong> sử dụng trực tiếp Gmail bạn nhập ở trên và cần xác nhận mã <strong>OTP 6 số gửi về Gmail</strong> sau khi thanh toán.
          </span>
        </div>
      </div>
    </form>
  )
}
