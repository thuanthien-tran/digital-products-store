"use client"

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { MuseVipPackageConfig } from "@/lib/muse-vip-config"
import { formatPrice } from "@/lib/utils"
import { useToast } from "@/hooks/use-toast"
import {
  ArrowRight,
  ExternalLink,
  Loader2,
  MessageCircle,
  ShieldCheck,
  Sparkles,
} from "lucide-react"

interface MuseVipClientProps {
  isEnabled: boolean
  productName: string
  packages: MuseVipPackageConfig[]
  workerOnline?: boolean
  vpnCountry?: string | null
}

const RAW_ZALO_PHONE = process.env.NEXT_PUBLIC_ZALO_PHONE_1 || "0356970964"
const ZALO_PHONE = RAW_ZALO_PHONE.replace(/\D/g, "") || "0356970964"

export function MuseVipClient({
  isEnabled,
  productName,
  packages,
  workerOnline = false,
}: MuseVipClientProps) {
  const router = useRouter()
  const { toast } = useToast()
  const [selectedKey, setSelectedKey] = useState<string>(packages[0]?.key || "")
  const [email, setEmail] = useState("")
  const [consentAccepted, setConsentAccepted] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [idempotencyKey] = useState(() =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `mv_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  )

  const selectedPackage = useMemo(() => {
    return packages.find((pkg) => pkg.key === selectedKey) || packages[0]
  }, [packages, selectedKey])

  const trimmedEmail = email.trim().toLowerCase()
  const isValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)

  const zaloMessage = useMemo(() => {
    if (!selectedPackage) {
      return `Chào shop CapyGo, mình muốn tư vấn tạo tài khoản ${productName}.`
    }
    return `Chào shop CapyGo, mình muốn tạo tài khoản Muse chính chủ gói: ${selectedPackage.name} (${formatPrice(selectedPackage.priceCents)})`
  }, [productName, selectedPackage])

  const zaloHref = useMemo(() => {
    return `https://zalo.me/${ZALO_PHONE}?text=${encodeURIComponent(zaloMessage)}`
  }, [zaloMessage])

  const canAutoOrder = isEnabled && workerOnline

  const handleAutoCheckout = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedPackage) return
    if (!isValidEmail) {
      toast({
        title: "Thiếu Gmail nhận tài khoản",
        description: "Vui lòng nhập địa chỉ Gmail chính chủ hợp lệ.",
        variant: "destructive",
      })
      return
    }
    if (!consentAccepted) {
      toast({
        title: "Chưa xác nhận thông tin",
        description: "Vui lòng tick xác nhận thông tin gói và Gmail trước khi tạo đơn.",
        variant: "destructive",
      })
      return
    }

    setSubmitting(true)
    try {
      const res = await fetch("/api/muse-vip/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          variantId: selectedPackage.variantId,
          packageKey: selectedPackage.key,
          quantity: 1,
          email: trimmedEmail,
          consentAccepted,
          idempotencyKey,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast({
          title: "Không thể tạo đơn",
          description: data.error || "Vui lòng thử lại sau.",
          variant: "destructive",
        })
        return
      }
      router.push(`/order/${data.id}?token=${encodeURIComponent(data.accessToken)}`)
    } catch {
      toast({
        title: "Lỗi kết nối",
        description: "Không thể kết nối máy chủ, vui lòng thử lại.",
        variant: "destructive",
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-10 items-start">
      {/* Left Column: Unboxed Hero & 3-Step Vertical Stepper (matches /buff-muse) */}
      <aside className="lg:col-span-5 space-y-5 lg:pt-2">
        <div className="space-y-3">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider border border-white/12 bg-white/[0.04] text-primary">
            <Sparkles className="size-3.5 shrink-0" />
            <span>Chính chủ · Kích hoạt tự động</span>
          </span>

          <h1 className="font-heading font-bold text-2xl sm:text-4xl tracking-tight leading-[1.12] text-[#F3F6F8]">
            Tạo Tài Khoản <span className="text-[#EAB067]">Muse AI</span>
          </h1>

          <p className="text-xs sm:text-sm text-white/65 leading-relaxed">
            Đăng ký trực tiếp trên Gmail chính chủ của bạn. Xác thực mã OTP 6 số ngay trên web và kích hoạt hoàn tất sau 1–3 phút.
          </p>
        </div>

        <div className="border-t border-dashed border-white/12 pt-5 space-y-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white/80">
            <ShieldCheck className="size-4 text-primary shrink-0" />
            <span>Quy trình xử lý tự động</span>
          </div>

          <ol className="relative space-y-3.5 text-xs text-white/65 leading-relaxed">
            <div
              aria-hidden="true"
              className="absolute left-3 top-3 bottom-3 w-px bg-gradient-to-b from-primary/45 via-white/15 to-emerald-400/35"
            />
            <li className="relative flex gap-3">
              <span className="relative z-10 size-6 rounded-full border border-primary/40 bg-[#0d1618] text-[11px] font-bold text-primary flex items-center justify-center shrink-0">
                1
              </span>
              <div>
                <strong className="text-white/95 block mb-0.5">Chọn gói &amp; Nhập Gmail</strong>
                Chọn gói Muse Trắng hoặc kèm 30B Token, điền Gmail chính chủ của bạn.
              </div>
            </li>
            <li className="relative flex gap-3">
              <span className="relative z-10 size-6 rounded-full border border-primary/40 bg-[#0d1618] text-[11px] font-bold text-primary flex items-center justify-center shrink-0">
                2
              </span>
              <div>
                <strong className="text-white/95 block mb-0.5">Xác nhận đơn / VietQR</strong>
                Tạo đơn miễn phí ngay lập tức hoặc quét VietQR đối soát tự động 24/7.
              </div>
            </li>
            <li className="relative flex gap-3">
              <span className="relative z-10 size-6 rounded-full border border-emerald-400/40 bg-[#0d1618] text-[11px] font-bold text-emerald-400 flex items-center justify-center shrink-0">
                3
              </span>
              <div>
                <strong className="text-white/95 block mb-0.5">Nhập mã OTP 6 số</strong>
                Lấy mã OTP gửi về Gmail, nhập trực tiếp trên web để hoàn tất kích hoạt.
              </div>
            </li>
          </ol>
        </div>

        <div className="border-t border-dashed border-white/12 pt-4 flex items-center justify-between text-xs">
          <span className="text-white/55">Cần hỗ trợ nhanh?</span>
          <a
            href={zaloHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/12 bg-white/[0.04] hover:bg-white/[0.08] text-white/90 font-medium transition-colors"
          >
            <MessageCircle className="size-3.5 text-primary" />
            <span>Nhắn Zalo →</span>
          </a>
        </div>
      </aside>

      {/* Right Column: Elevated Matte Action Card (matches /buff-muse) */}
      <form
        onSubmit={handleAutoCheckout}
        className="lg:col-span-7 relative overflow-hidden rounded-2xl border border-[#24353D] border-t-2 border-t-[#EAB067]/85 bg-[#131F25] p-4 sm:p-6 space-y-5 shadow-2xl shadow-black/60"
      >
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#24353D]/80">
          <div className="flex items-center gap-2.5">
            <span className="size-8 rounded-xl bg-[#EAB067]/15 border border-[#EAB067]/30 flex items-center justify-center text-[#EAB067]">
              <Sparkles className="size-4" />
            </span>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#F3F6F8]">
                Dịch Vụ Tạo Tài Khoản Muse AI
              </h2>
              <p className="text-[11px] sm:text-xs text-white/55">
                Gmail chính chủ · Kích hoạt OTP trực tiếp trên web
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
              canAutoOrder
                ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/30"
                : "bg-amber-500/10 text-amber-300 border-amber-500/30"
            }`}
          >
            <span
              className={`size-1.5 rounded-full ${
                canAutoOrder ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
              }`}
            />
            {canAutoOrder ? "Sẵn sàng nhận đơn" : isEnabled ? "Đang bảo trì" : "Tạm ngưng"}
          </span>
        </div>

        {/* 1. Package Selector (2 side-by-side cards like /buff-muse) */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-foreground">
              1. Chọn gói tài khoản <span className="text-primary">*</span>
            </span>
            <span className="text-[11px] text-muted-foreground">Bảo mật Gmail chính chủ</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {packages.map((pkg) => {
              const isSelected = pkg.key === selectedPackage?.key
              return (
                <button
                  key={pkg.key}
                  type="button"
                  onClick={() => setSelectedKey(pkg.key)}
                  className={`relative text-left p-3.5 rounded-xl border transition-all active:scale-[0.98] cursor-pointer ${
                    isSelected
                      ? "border-[#EAB067] bg-[#EAB067]/[0.09] ring-1 ring-[#EAB067]/35"
                      : "border-[#24353D] bg-[#0A1014] hover:border-[#364E59] hover:bg-[#18252B]/70"
                  }`}
                >
                  <div className="font-heading font-bold text-sm text-white pr-2">
                    {pkg.name}
                  </div>
                  <p className="text-[11px] text-white/55 mt-1 line-clamp-1">
                    {pkg.description}
                  </p>
                  <div className="flex items-baseline gap-2 mt-2">
                    <span className="text-sm font-bold text-primary tabular-nums">
                      {pkg.priceCents === 0 ? "Miễn phí" : formatPrice(pkg.priceCents)}
                    </span>
                    {pkg.compareAtPriceCents !== null &&
                      pkg.compareAtPriceCents > pkg.priceCents && (
                        <span className="text-[11px] text-white/35 line-through tabular-nums">
                          {formatPrice(pkg.compareAtPriceCents)}
                        </span>
                      )}
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        {/* 2. Customer Gmail Input (when Auto Order enabled) */}
        {canAutoOrder && (
          <div className="space-y-2">
            <label
              htmlFor="muse-vip-email"
              className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-foreground block"
            >
              2. Nhập Gmail chính chủ <span className="text-primary">*</span>
            </label>
            <div className="relative">
              <input
                id="muse-vip-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tenban@gmail.com"
                className={`w-full h-11 px-3.5 pr-20 rounded-xl bg-background border text-sm text-foreground placeholder:text-xs placeholder:text-muted-foreground/60 focus:outline-none transition-colors ${
                  isValidEmail
                    ? "border-emerald-500/45 focus:border-primary"
                    : "border-border focus:border-primary"
                }`}
              />
              {isValidEmail && (
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-emerald-400">
                  ✓ Hợp lệ
                </span>
              )}
            </div>
          </div>
        )}

        {/* Summary & CTA */}
        <div className="pt-2 border-t border-[#24353D]/80 space-y-3.5">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-xs text-white/60 truncate">
              Gói đã chọn: <strong className="text-white">{selectedPackage?.name || "-"}</strong>
            </span>
            <span className="text-xs text-white/60 shrink-0">
              Tổng thanh toán:{" "}
              <strong className="text-lg sm:text-xl font-extrabold text-[#F3F6F8] tabular-nums ml-1">
                {selectedPackage?.priceCents === 0
                  ? "Miễn phí"
                  : formatPrice(selectedPackage?.priceCents || 0)}
              </strong>
            </span>
          </div>

          {canAutoOrder ? (
            <>
              <label className="flex items-start gap-2 text-xs text-white/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                  className="mt-0.5 accent-[#EAB067]"
                />
                <span>
                  {selectedPackage?.priceCents === 0
                    ? "Tôi đã kiểm tra đúng gói và Gmail; sẵn sàng nhập mã OTP 6 số gửi về Gmail."
                    : "Tôi đã kiểm tra đúng gói và Gmail; sẵn sàng nhập mã OTP 6 số sau khi thanh toán."}
                </span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="group w-full h-12 rounded-xl bg-[#EAB067] hover:bg-[#F4C483] text-[#0E161B] font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-60 cursor-pointer shadow-lg shadow-[#EAB067]/15"
              >
                {submitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    <span>Đang tạo đơn...</span>
                  </>
                ) : (
                  <>
                    <span>
                      {selectedPackage?.priceCents === 0
                        ? "Tạo tài khoản miễn phí · Nhập OTP"
                        : `Thanh toán ${formatPrice(selectedPackage?.priceCents || 0)} · Nhập OTP`}
                    </span>
                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                  </>
                )}
              </button>
            </>
          ) : (
            <a
              href={zaloHref}
              target="_blank"
              rel="noopener noreferrer"
              className="group w-full h-12 rounded-xl bg-[#EAB067] hover:bg-[#F4C483] text-[#0E161B] font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all shadow-lg shadow-[#EAB067]/15"
            >
              <MessageCircle className="size-4" />
              <span>Nhắn Zalo tạo tài khoản ngay ({ZALO_PHONE})</span>
              <ExternalLink className="size-3.5" />
            </a>
          )}
        </div>
      </form>
    </div>
  )
}
