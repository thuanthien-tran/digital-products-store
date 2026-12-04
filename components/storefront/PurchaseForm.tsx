"use client"

import { useState, useRef, useId, useEffect, useCallback } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useToast } from "@/hooks/use-toast"
import { formatPrice } from "@/lib/utils"
import {
  ArrowRight,
  Loader2,
  AlertCircle,
  AlertTriangle,
  Plus,
  Minus,
  ShieldCheck,
  Clock,
  MessageCircle,
  Tag,
  CheckCircle2,
  Check,
  ChevronDown,
  X,
} from "lucide-react"

export interface PurchaseVariant {
  id: string
  name: string
  priceCents: number
  compareAtPriceCents: number | null
  availableStock: number
  minQuantity?: number
  maxQuantity?: number | null
  tokenAmountB?: number | null
  isActive?: boolean
}

export interface PurchaseFormProps {
  product: {
    id: string
    name: string
    deliveryType: string
    fulfillmentType?: string
    quantityMode?: string
    requiresInviteCode?: boolean
    statusOverride?: string | null
    noticeNotes?: string | null
    warrantyTerms?: string | null
  }
  variants: PurchaseVariant[]
}

// Regex matching RFC 5322 simplified standard
const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/

// Detect duration tag from variant name
function detectDurationTag(name: string): string | null {
  const match = name.match(/(\d+\s*(?:tháng|thang|năm|nam|ngày|ngay|tuần|tuan|h|giờ|gio|m|y))/i)
  if (match) return match[1].trim()
  if (/vĩnh viễn|lifetime/i.test(name)) return "Vĩnh viễn"
  return null
}

// Detect condition tag (KBH, VPN) from variant name
function detectVariantBadge(name: string): string | null {
  if (/kbh|không bảo hành|ko bảo hành/i.test(name)) return "KBH (Không bảo hành)"
  if (/vpn/i.test(name)) return "Yêu cầu VPN"
  return null
}

export function PurchaseForm({ product, variants }: PurchaseFormProps) {
  const router = useRouter()
  const { toast } = useToast()
  const formId = useId()

  // Dynamic live availability state (polled every 20s when active, preserving user form inputs)
  const [liveStockMap, setLiveStockMap] = useState<Record<string, { availableStock: number; isPurchasable: boolean }>>({})
  const isPollingRef = useRef(false)

  const getEffectiveStock = useCallback((v: PurchaseVariant): number => {
    if (liveStockMap[v.id] !== undefined) {
      return liveStockMap[v.id].availableStock
    }
    return v.availableStock
  }, [liveStockMap])

  // Default to first variant that has stock, otherwise first
  const initialVariant = variants.find((v) => v.availableStock > 0) || variants[0]
  const [selectedVariantId, setSelectedVariantId] = useState<string>(initialVariant?.id || "")
  const [quantity, setQuantity] = useState<number>(1)
  const [email, setEmail] = useState("")
  const [emailTouched, setEmailTouched] = useState(false)
  const [emailError, setEmailError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [consentAgreed, setConsentAgreed] = useState(false)
  const [consentError, setConsentError] = useState(false)
  const [inviteCode, setInviteCode] = useState("")
  const [inviteCodeError, setInviteCodeError] = useState<string | null>(null)

  // Coupon state
  const [couponInput, setCouponInput] = useState("")
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string
    name: string
    discountType: "fixed" | "percentage"
    discountValue: number
    maxDiscountCents: number | null
    subtotalCents: number
    discountCents: number
    finalTotalCents: number
    description: string
  } | null>(null)
  const [couponLoading, setCouponLoading] = useState(false)
  const [couponError, setCouponError] = useState<string | null>(null)
  const [couponSuccessMessage, setCouponSuccessMessage] = useState<string | null>(null)
  const [isCouponOpen, setIsCouponOpen] = useState(false)
  const couponAbortControllerRef = useRef<AbortController | null>(null)
  const emailInputRef = useRef<HTMLInputElement>(null)
  const inviteCodeInputRef = useRef<HTMLInputElement>(null)
  const consentInputRef = useRef<HTMLInputElement>(null)
  const idempotencyKeyRef = useRef<string>(
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `ord_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
  )

  const isSubmittingRef = useRef(false)
  const radioRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const formRef = useRef<HTMLFormElement>(null)
  const submitBtnRef = useRef<HTMLButtonElement>(null)
  const [isSubmitVisible, setIsSubmitVisible] = useState(true)
  const [isInputFocused, setIsInputFocused] = useState(false)

  // Track submit button visibility for smart Mobile Sticky Checkout Bar
  useEffect(() => {
    const btn = submitBtnRef.current
    if (!btn || typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (entry) setIsSubmitVisible(entry.isIntersecting)
      },
      { threshold: 0.25 }
    )
    observer.observe(btn)
    return () => observer.disconnect()
  }, [])

  // Poll live availability without losing any user selections or input data
  const pollAvailability = useCallback(async () => {
    if (isPollingRef.current) return
    if (typeof document !== "undefined" && (document.hidden || document.visibilityState === "hidden")) return

    isPollingRef.current = true
    try {
      const vIds = variants.map((v) => v.id).join(",")
      if (!vIds) return

      const res = await fetch(`/api/store/availability?variantIds=${vIds}`, { cache: "no-store" })
      if (!res.ok) return
      const data = await res.json()
      if (data && data.variants) {
        setLiveStockMap((prev) => ({
          ...prev,
          ...data.variants,
        }))
      }
    } catch {
      // Non-blocking silent backoff
    } finally {
      isPollingRef.current = false
    }
  }, [variants])

  useEffect(() => {
    const initialTimer = setTimeout(() => {
      void pollAvailability()
    }, 0)
    const interval = setInterval(pollAvailability, 20000)

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void pollAvailability()
      }
    }
    document.addEventListener("visibilitychange", onVisibilityChange)

    return () => {
      clearTimeout(initialTimer)
      clearInterval(interval)
      document.removeEventListener("visibilitychange", onVisibilityChange)
    }
  }, [pollAvailability])

  const selectedVariant = variants.find((v) => v.id === selectedVariantId)
  const isStrictSerialProduct =
    product.fulfillmentType === "serials" && product.deliveryType === "serials"
  const isBuffProduct =
    !isStrictSerialProduct &&
    (product.fulfillmentType === "buff" ||
      product.deliveryType === "buff" ||
      product.deliveryType === "service" ||
      Boolean(selectedVariant?.tokenAmountB) ||
      variants.some((v) => Boolean(v.tokenAmountB)) ||
      /buff/i.test(`${product.name} ${selectedVariant?.name || ""}`))

  const isVariantOutOfStock = useCallback(
    (v: PurchaseVariant): boolean => {
      if (product.statusOverride === "out_of_stock") return true
      if (v.isActive === false) return true
      if (product.statusOverride === "in_stock" || product.deliveryType === "contact") return false
      if (isStrictSerialProduct) return getEffectiveStock(v) <= 0
      const isBuffVariant = isBuffProduct || Boolean(v.tokenAmountB) || /buff|\d+b/i.test(v.name)
      if (isBuffVariant) return false
      return getEffectiveStock(v) <= 0
    },
    [product.statusOverride, product.deliveryType, isStrictSerialProduct, isBuffProduct, getEffectiveStock]
  )

  // Buff Token Muse AI allows flexible quantity up to 5
  const isFixedPackage = isBuffProduct ? false : product.quantityMode === "fixed_package"
  const rawStock = selectedVariant ? getEffectiveStock(selectedVariant) : 0
  const effectiveStock = selectedVariant
    ? product.statusOverride === "out_of_stock"
      ? 0
      : isBuffProduct
      ? Math.max(rawStock, 999)
      : rawStock
    : 0
  const isOutOfStock = !selectedVariant || isVariantOutOfStock(selectedVariant)

  // Quantity limits: Buff Token Muse AI supports up to 5 per order
  const maxAllowedQuantity = isBuffProduct
    ? 5
    : isFixedPackage
    ? 1
    : Math.min(selectedVariant?.maxQuantity || 50, Math.max(1, effectiveStock))

  // Price calculations
  const unitPrice = selectedVariant?.priceCents || 0
  const subtotalPrice = unitPrice * quantity
  const discountAmount = appliedCoupon ? appliedCoupon.discountCents : 0
  const finalPrice = appliedCoupon ? appliedCoupon.finalTotalCents : subtotalPrice

  const rawCompare = selectedVariant?.compareAtPriceCents || null
  const hasValidCompare = Boolean(rawCompare && rawCompare > unitPrice)
  const compareTotalPrice = hasValidCompare && rawCompare ? rawCompare * quantity : null
  const savingsAmount = compareTotalPrice ? compareTotalPrice - subtotalPrice : null
  const discountPercent =
    hasValidCompare && rawCompare
      ? Math.floor(((rawCompare - unitPrice) / rawCompare) * 100)
      : null

  const handleApplyCoupon = useCallback(async (codeToApply?: string) => {
    const rawCode = (codeToApply !== undefined ? codeToApply : couponInput).trim().toUpperCase()
    if (!rawCode) {
      setCouponError("Vui lòng nhập mã giảm giá")
      return
    }

    if (couponAbortControllerRef.current) {
      couponAbortControllerRef.current.abort()
    }
    const controller = new AbortController()
    couponAbortControllerRef.current = controller

    setCouponLoading(true)
    setCouponError(null)
    setCouponSuccessMessage(null)

    try {
      const res = await fetch("/api/coupons/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: rawCode,
          email: email.trim().toLowerCase() || undefined,
          items: [
            {
              variantId: selectedVariantId,
              quantity: Math.max(1, Math.min(quantity, maxAllowedQuantity)),
            },
          ],
        }),
        signal: controller.signal,
      })

      const data = await res.json().catch(() => ({}))
      const couponObj = data.coupon || (data.code && data.valid ? {
        id: data.couponId || "",
        code: data.code,
        name: data.name || data.code,
        discountType: data.discountType === "percent" ? "percentage" : "fixed",
        discountValue: data.discountValue || 0,
        maxDiscountCents: data.maxDiscountCents ?? null,
        subtotalCents: data.subtotalCents ?? subtotalPrice,
        discountCents: data.discountCents ?? 0,
        finalTotalCents: data.totalCents ?? data.finalTotalCents ?? (subtotalPrice - (data.discountCents ?? 0)),
        description: data.name || data.code,
      } : null)

      if (!res.ok || !data.valid || !couponObj) {
        setAppliedCoupon(null)
        setCouponError(data.error || "Mã giảm giá không hợp lệ hoặc không đủ điều kiện áp dụng")
      } else {
        setAppliedCoupon(couponObj)
        setCouponInput(couponObj.code)
        setCouponError(null)
        setCouponSuccessMessage(`Áp dụng thành công: ${couponObj.name} (-${formatPrice(couponObj.discountCents)})`)
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") return
      console.error("[PurchaseForm] Lỗi kiểm tra coupon:", err)
      setAppliedCoupon(null)
      setCouponError(err instanceof Error && !err.message.includes("fetch") ? err.message : "Lỗi kết nối khi kiểm tra mã giảm giá")
    } finally {
      setCouponLoading(false)
    }
  }, [couponInput, email, selectedVariantId, quantity, maxAllowedQuantity])

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null)
    setCouponInput("")
    setCouponError(null)
    setCouponSuccessMessage(null)
  }

  // Re-verify applied coupon if variant or quantity changes
  useEffect(() => {
    if (!appliedCoupon) return
    const currentCode = appliedCoupon.code
    const timer = setTimeout(() => {
      handleApplyCoupon(currentCode)
    }, 250)
    return () => clearTimeout(timer)
  }, [selectedVariantId, quantity, handleApplyCoupon])

  // Keep coupon panel open whenever a coupon is applied or has an error
  const couponPanelOpen = isCouponOpen || Boolean(appliedCoupon) || Boolean(couponError)

  // Validate email
  const validateEmailValue = (val: string): string | null => {
    const trimmed = val.trim()
    if (!trimmed) {
      return "Vui lòng nhập địa chỉ email của bạn"
    }
    if (!EMAIL_REGEX.test(trimmed)) {
      return "Địa chỉ email không đúng định dạng (ví dụ: ban@gmail.com)"
    }
    return null
  }

  const handleEmailBlur = () => {
    setEmailTouched(true)
    setEmailError(validateEmailValue(email))
  }

  const handleEmailChange = (val: string) => {
    setEmail(val)
    if (emailTouched) {
      setEmailError(validateEmailValue(val))
    }
    if (submitError) {
      setSubmitError(null)
    }
  }

  // Handle keyboard navigation for radio group
  const handleKeyDown = (e: React.KeyboardEvent, currentIndex: number) => {
    const availableVariants = variants.filter((v) => !isVariantOutOfStock(v))
    if (availableVariants.length === 0) return

    let nextIndex = -1
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      e.preventDefault()
      nextIndex = (currentIndex + 1) % variants.length
      while (isVariantOutOfStock(variants[nextIndex]) && nextIndex !== currentIndex) {
        nextIndex = (nextIndex + 1) % variants.length
      }
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      e.preventDefault()
      nextIndex = (currentIndex - 1 + variants.length) % variants.length
      while (isVariantOutOfStock(variants[nextIndex]) && nextIndex !== currentIndex) {
        nextIndex = (nextIndex - 1 + variants.length) % variants.length
      }
    }

    if (nextIndex >= 0 && variants[nextIndex] && !isVariantOutOfStock(variants[nextIndex])) {
      const nextVariant = variants[nextIndex]
      setSelectedVariantId(nextVariant.id)
      setQuantity(1)
      radioRefs.current.get(nextVariant.id)?.focus()
    }
  }

  const handleSelectVariant = (id: string) => {
    const v = variants.find((item) => item.id === id)
    if (!v || isVariantOutOfStock(v)) return
    setSelectedVariantId(id)
    setQuantity(1)
    setSubmitError(null)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitError(null)

    // Validate email
    const err = validateEmailValue(email)
    setEmailTouched(true)
    if (err) {
      setEmailError(err)
      emailInputRef.current?.focus()
      emailInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })
      return
    }

    if (!selectedVariant || isOutOfStock) {
      setSubmitError("Gói bạn chọn hiện đã hết hàng trong kho. Vui lòng chọn gói khác.")
      return
    }

    if (isBuffProduct || product.requiresInviteCode) {
      const cleanCode = inviteCode.trim().toUpperCase()
      if (!cleanCode || cleanCode.length < 4 || cleanCode.length > 20) {
        setInviteCodeError("Mã mời phải từ 4 đến 20 ký tự chữ hoặc số.")
        setSubmitError("Vui lòng nhập chính xác mã mời nhận token để tiếp tục.")
        inviteCodeInputRef.current?.focus()
        inviteCodeInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })
        return
      }
    }

    if (!consentAgreed) {
      setConsentError(true)
      setSubmitError("Vui lòng tích chọn đồng ý với Điều khoản dịch vụ và Chính sách bảo mật trước khi tiếp tục.")
      consentInputRef.current?.focus()
      consentInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })
      return
    }

    // Guard against double submission
    if (isSubmittingRef.current || loading) return
    isSubmittingRef.current = true
    setLoading(true)

    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          consentAccepted: true,
          consentTimestamp: new Date().toISOString(),
          note: isBuffProduct && inviteCode ? `Mã mời: ${inviteCode.trim().toUpperCase()}` : undefined,
          inviteCode: isBuffProduct && inviteCode ? inviteCode.trim().toUpperCase() : undefined,
          couponCode: appliedCoupon ? appliedCoupon.code : undefined,
          idempotencyKey: idempotencyKeyRef.current,
          items: [
            {
              productId: product.id,
              variantId: selectedVariant.id,
              quantity: Math.max(1, Math.min(quantity, maxAllowedQuantity)),
            },
          ],
        }),
      })

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}))
        // If stock changed or unverified, update local state immediately without wiping inputs
        if (errorData.code === "OUT_OF_STOCK" || errorData.code === "INSUFFICIENT_STOCK") {
          setLiveStockMap((prev) => ({
            ...prev,
            [selectedVariant.id]: {
              availableStock: errorData.availableStock ?? 0,
              isPurchasable: (errorData.availableStock ?? 0) > 0,
              displayStatus: (errorData.availableStock ?? 0) > 0 ? "available" : "out_of_stock",
            },
          }))
        }
        throw new Error(errorData.error || "Không thể khởi tạo đơn hàng. Vui lòng thử lại.")
      }

      const data = await res.json()
      router.push(`/order/${data.id}`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Đã có lỗi xảy ra khi tạo đơn hàng."
      setSubmitError(msg)
      toast({
        title: "Không thể tạo đơn hàng",
        description: msg,
        variant: "destructive",
      })
      isSubmittingRef.current = false
      setLoading(false)
    }
  }

  // Detect critical condition notes
  const isKBH = /kbh|không bảo hành|no warranty|\(nw\)/i.test(`${selectedVariant?.name || ""} ${product.name}`)
  const isVPN = /vpn|ấn độ|india/i.test(`${selectedVariant?.name || ""} ${product.noticeNotes || ""}`)

  // Compute Buff Token per-unit and total capacity (display only — preserves exact backend/provider logic)
  const selectedUnitTokenB = (() => {
    if (!selectedVariant) return null
    const match = selectedVariant.name.match(/(\d+)\s*b\b/i)
    if (match) return parseInt(match[1], 10)
    return selectedVariant.tokenAmountB ?? null
  })()
  const totalTokenB = selectedUnitTokenB ? selectedUnitTokenB * quantity : null

  return (
    <div className="rounded-2xl border border-border bg-card p-4 sm:p-6 text-foreground space-y-4 sm:space-y-5">
      {/* A. Header: Title & Stock Status (Desktop only — mobile already displays status in top product row) */}
      <div className="hidden lg:flex items-center justify-between gap-2 pb-4 border-b border-border">
        <div>
          <h2 className="text-lg font-bold text-foreground tracking-tight">
            Đặt mua gói
          </h2>
          <p className="text-[13px] text-muted-foreground mt-0.5">
            Chọn gói phù hợp và điền thông tin nhận đơn
          </p>
        </div>

        <div className="shrink-0">
          {isOutOfStock ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-secondary text-muted-foreground border border-border">
              <span className="size-1.5 rounded-full bg-rose-400" />
              Hết hàng
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
              <span className="size-1.5 rounded-full bg-emerald-400" />
              Còn hàng
            </span>
          )}
        </div>
      </div>

      <form
        ref={formRef}
        onSubmit={handleSubmit}
        onFocusCapture={(e) => {
          const tag = (e.target as HTMLElement)?.tagName
          if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
            setIsInputFocused(true)
          }
        }}
        onBlurCapture={() => {
          setTimeout(() => {
            const activeTag = document.activeElement?.tagName
            if (activeTag !== "INPUT" && activeTag !== "TEXTAREA" && activeTag !== "SELECT") {
              setIsInputFocused(false)
            }
          }, 80)
        }}
        className="space-y-4 sm:space-y-5"
        noValidate
      >
        {/* B. Chọn gói (Single-variant compact bar | Multi-variant 2-col grid on mobile) */}
        {variants.length === 1 && selectedVariant ? (
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-primary/40 bg-primary/10">
            <div className="min-w-0 space-y-0.5">
              <span className="text-xs sm:text-sm font-bold text-foreground block truncate">
                {selectedVariant.name}
              </span>
              <span className="text-[11px] text-muted-foreground block">
                {product.deliveryType === "contact"
                  ? "Cấp qua Zalo"
                  : isOutOfStock
                  ? "Tạm hết hàng"
                  : `Kho còn: ${effectiveStock}`}
              </span>
            </div>
            <div className="text-right shrink-0">
              <span className="text-base font-bold text-primary tabular-nums block">
                {formatPrice(selectedVariant.priceCents)}
              </span>
              {selectedVariant.compareAtPriceCents &&
                selectedVariant.compareAtPriceCents > selectedVariant.priceCents && (
                  <span className="text-[11px] text-muted-foreground/70 line-through tabular-nums block">
                    {formatPrice(selectedVariant.compareAtPriceCents)}
                  </span>
                )}
            </div>
          </div>
        ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              id={`${formId}-variant-label`}
              className="text-[11px] sm:text-xs font-bold text-foreground uppercase tracking-wider block"
            >
              {isBuffProduct ? "1. Chọn gói dung lượng *" : "1. Chọn gói / thời hạn *"}
            </label>
            <span className="text-[11px] text-muted-foreground font-medium shrink-0">
              {variants.length} gói
            </span>
          </div>

          <div
            role="radiogroup"
            aria-labelledby={`${formId}-variant-label`}
            className="grid grid-cols-2 sm:flex sm:flex-col gap-2"
          >
            {variants.map((v, idx) => {
              const isSelected = selectedVariantId === v.id
              const vStock = getEffectiveStock(v)
              const outOfStock = isVariantOutOfStock(v)
              const durationTag = detectDurationTag(v.name)
              const conditionBadge = detectVariantBadge(v.name)
              const hasDiscount = Boolean(v.compareAtPriceCents && v.compareAtPriceCents > v.priceCents)
              const vDiscountPct = hasDiscount && v.compareAtPriceCents
                ? Math.floor(((v.compareAtPriceCents - v.priceCents) / v.compareAtPriceCents) * 100)
                : null

              return (
                <div
                  key={v.id}
                  ref={(el) => {
                    if (el) radioRefs.current.set(v.id, el)
                    else radioRefs.current.delete(v.id)
                  }}
                  role="radio"
                  tabIndex={isSelected ? 0 : outOfStock ? -1 : 0}
                  aria-checked={isSelected}
                  aria-disabled={outOfStock}
                  onClick={() => !outOfStock && handleSelectVariant(v.id)}
                  onKeyDown={(e) => {
                    if (e.key === " " || e.key === "Enter") {
                      e.preventDefault()
                      if (!outOfStock) handleSelectVariant(v.id)
                    } else {
                      handleKeyDown(e, idx)
                    }
                  }}
                  className={`group relative flex flex-col sm:flex-row sm:items-center justify-between p-2.5 sm:p-4 rounded-xl border text-left transition-ui select-none outline-none ${
                    outOfStock
                      ? "opacity-40 cursor-not-allowed bg-secondary/10 border-border/40"
                      : isSelected
                      ? "border-caramel bg-caramel/10 ring-1 ring-caramel/80 cursor-pointer shadow-sm active:scale-[0.98]"
                      : "border-border/80 bg-secondary/30 hover:border-border hover:bg-secondary/60 cursor-pointer active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-caramel-light focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  }`}
                >
                  {/* Left: Radio Check Indicator & Package Title */}
                  <div className="flex items-start gap-2 sm:gap-3 min-w-0 sm:pr-2">
                    <div
                      className={`size-4 sm:size-5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 transition-btn ${
                        outOfStock
                          ? "border-border bg-secondary/20"
                          : isSelected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background group-hover:border-muted-foreground"
                      }`}
                    >
                      {isSelected && <Check className="size-2.5 sm:size-3 animate-chip-in" strokeWidth={3} />}
                    </div>

                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`text-xs sm:text-sm font-semibold leading-snug line-clamp-2 sm:line-clamp-none break-words ${isSelected ? "text-foreground font-bold" : "text-foreground/90"}`}>
                          {v.name}
                        </span>

                        {(() => {
                          let displayB = v.tokenAmountB
                          const match = v.name.match(/(\d+)\s*b\b/i)
                          if (match) {
                            displayB = parseInt(match[1], 10)
                          }
                          return displayB ? (
                            <span className="hidden sm:inline-block text-[10px] font-bold px-2 py-0.5 rounded-md bg-caramel/20 text-caramel border border-caramel/40">
                              ⚡ Nạp {displayB}B Token (~{displayB} tỷ Tokens)
                            </span>
                          ) : null
                        })()}

                        {conditionBadge && (
                          <span className="hidden sm:inline-block text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-300 border border-amber-500/30">
                            {conditionBadge}
                          </span>
                        )}
                      </div>

                      <div className="hidden sm:flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                        {durationTag && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                            <Clock className="size-3 text-muted-foreground/70" />
                            {durationTag}
                          </span>
                        )}
                        <span className="text-[11px]">
                          {isBuffProduct
                            ? "Sẵn sàng nạp tự động 24/7"
                            : product.deliveryType === "contact"
                            ? "Sẵn sàng cấp qua Zalo"
                            : outOfStock
                            ? "Hết hàng"
                            : `Kho còn: ${vStock}`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Right: Pricing & Discount Tag */}
                  <div className="mt-2 sm:mt-0 pt-1.5 sm:pt-0 border-t sm:border-t-0 border-border/40 flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-1 shrink-0">
                    <div className="flex items-baseline gap-1">
                      <span className="text-[13px] sm:text-base font-bold text-foreground tabular-nums whitespace-nowrap">
                        {formatPrice(v.priceCents)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      {v.compareAtPriceCents && v.compareAtPriceCents > v.priceCents && (
                        <span className="hidden sm:inline text-xs text-muted-foreground/60 line-through tabular-nums">
                          {formatPrice(v.compareAtPriceCents)}
                        </span>
                      )}
                      {vDiscountPct && vDiscountPct >= 1 && (
                        <span className="text-[9.5px] sm:text-[10px] font-bold text-rose-300 bg-rose-500/15 border border-rose-500/30 px-1.5 py-0.2 rounded-full tabular-nums">
                          -{vDiscountPct}%
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
        )}

        {/* Hide unusable checkout inputs when product is out of stock (except contact-only) */}
        {!isOutOfStock && product.deliveryType !== "contact" && (
          <>
        {/* C. Email nhận thông tin đơn hàng */}
        <div className="space-y-1.5">
          <label
            htmlFor="customer-email"
            className="text-xs font-bold text-foreground uppercase tracking-wider block"
          >
            2. Email nhận thông tin đơn hàng *
          </label>
          <div className="relative">
            <input
              ref={emailInputRef}
              id="customer-email"
              type="email"
              autoComplete="email"
              placeholder="ban@example.com"
              value={email}
              onChange={(e) => handleEmailChange(e.target.value)}
              onBlur={handleEmailBlur}
              required
              aria-required="true"
              aria-invalid={Boolean(emailTouched && emailError)}
              aria-describedby={emailTouched && emailError ? `${formId}-email-error ${formId}-email-hint` : `${formId}-email-hint`}
              className={`w-full h-11 px-3.5 rounded-xl border bg-secondary/40 text-foreground text-sm placeholder:text-muted-foreground/50 transition-all focus:outline-none ${
                emailTouched && emailError
                  ? "border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-500/20"
                  : "border-border hover:border-border/90 focus:border-caramel focus:ring-2 focus:ring-caramel/20"
              }`}
            />
          </div>

          {emailTouched && emailError ? (
            <p
              id={`${formId}-email-error`}
              className="text-xs text-red-400 font-medium mt-1 flex items-center gap-1 animate-in fade-in duration-150"
            >
              <AlertCircle className="size-3.5 shrink-0" />
              <span>{emailError}</span>
            </p>
          ) : (
            <p id={`${formId}-email-hint`} className="text-xs text-muted-foreground mt-1 leading-relaxed">
              Dùng để nhận thông tin tài khoản và xác nhận đơn hàng.
            </p>
          )}
        </div>

        {/* Trường nhập Mã Mời (Invite Code) dành riêng cho các gói Buff Token */}
        {(isBuffProduct || product.requiresInviteCode) && (
          <div className="space-y-1.5 p-3 sm:p-3.5 rounded-xl border border-caramel/30 bg-caramel/5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="customer-invite-code" className="text-[11px] sm:text-xs font-bold text-caramel uppercase tracking-wider block">
                Mã mời (Invite Code) *
              </label>
              <span className="text-[11px] text-muted-foreground font-mono shrink-0">
                {inviteCode.length}/20
              </span>
            </div>
            <input
              ref={inviteCodeInputRef}
              id="customer-invite-code"
              type="text"
              maxLength={20}
              placeholder="VD: 0FBALX"
              value={inviteCode}
              onChange={(e) => {
                const val = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "")
                setInviteCode(val)
                if (inviteCodeError && val.length >= 4) setInviteCodeError(null)
              }}
              className={`w-full h-10 sm:h-11 px-3 sm:px-3.5 rounded-xl border bg-secondary/40 text-foreground font-mono text-sm tracking-widest uppercase placeholder:text-muted-foreground/50 transition-ui focus:outline-none ${
                inviteCodeError
                  ? "border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-500/20"
                  : "border-caramel/50 hover:border-caramel focus:border-caramel focus:ring-2 focus:ring-caramel/20"
              }`}
            />
            {inviteCodeError ? (
              <p className="text-xs text-red-400 font-medium mt-1 flex items-center gap-1">
                <AlertCircle className="size-3.5 shrink-0" />
                <span>{inviteCodeError}</span>
              </p>
            ) : (
              <p className="text-[11px] sm:text-xs text-muted-foreground leading-snug">
                Nhập mã mời trong tài khoản Muse AI để nạp tự động sau thanh toán.
              </p>
            )}
          </div>
        )}

        {/* D. Số lượng mua (Clean hairline divider instead of nested box) */}
        <div className="flex items-center justify-between pt-3 border-t border-border/70">
          <div>
            <span className="text-xs font-bold text-foreground uppercase tracking-wider block">
              Số lượng mua
            </span>
            <span className="text-[11px] text-muted-foreground">
              {isFixedPackage
                ? "Gói cố định 1 lượt nạp / đơn"
                : `Tối đa ${maxAllowedQuantity} ${isBuffProduct ? "lượt nạp" : "tài khoản"} / đơn`}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {!isFixedPackage ? (
              <>
                <button
                  type="button"
                  onClick={() => setQuantity((prev) => Math.max(1, prev - 1))}
                  disabled={quantity <= 1}
                  aria-label="Giảm số lượng"
                  className="size-8 rounded-lg border border-border bg-secondary hover:bg-secondary/80 flex items-center justify-center text-foreground disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Minus className="size-3.5" />
                </button>

                <span className="w-9 text-center font-bold text-sm text-foreground tabular-nums">
                  {quantity}
                </span>

                <button
                  type="button"
                  onClick={() => setQuantity((prev) => Math.min(maxAllowedQuantity, prev + 1))}
                  disabled={quantity >= maxAllowedQuantity}
                  aria-label="Tăng số lượng"
                  className="size-8 rounded-lg border border-border bg-secondary hover:bg-secondary/80 flex items-center justify-center text-foreground disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Plus className="size-3.5" />
                </button>
              </>
            ) : (
              <span className="px-3 py-1 rounded-lg border border-border bg-secondary/60 font-bold text-sm text-foreground tabular-nums">
                1
              </span>
            )}
          </div>
        </div>

        {/* Condition notice if KBH or VPN is required */}
        {(isKBH || isVPN) && (
          <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-200 text-xs flex items-start gap-2.5 leading-relaxed">
            <AlertTriangle className="size-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              {isKBH && (
                <p>
                  <strong>Lưu ý bảo hành:</strong> Gói mua ở chế độ Không bảo hành (KBH). Vui lòng kiểm tra và kích hoạt ngay sau khi nhận mã.
                </p>
              )}
              {isVPN && (
                <p className={isKBH ? "mt-1" : ""}>
                  <strong>Lưu ý kích hoạt:</strong> Gói yêu cầu kết nối VPN khu vực chỉ định trong lần kích hoạt đầu tiên.
                </p>
              )}
            </div>
          </div>
        )}

        {/* General Error Banner */}
        {submitError && (
          <div className="p-3.5 rounded-xl border border-red-500/30 bg-red-500/10 text-red-300 text-xs font-medium flex items-start gap-2 animate-in fade-in duration-150">
            <AlertCircle className="size-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{submitError}</span>
          </div>
        )}

        {/* Collapsible Coupon Code Section (auto-opens when applied or on error) */}
        <div className="rounded-xl border border-border bg-background/60 overflow-hidden">
          <button
            type="button"
            onClick={() => setIsCouponOpen((prev) => !prev)}
            aria-expanded={couponPanelOpen}
            className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between text-xs sm:text-[13px] font-medium text-foreground hover:bg-secondary/60 transition-btn cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Tag className="size-4 text-primary shrink-0" />
              <span>
                {appliedCoupon
                  ? `Mã giảm giá: ${appliedCoupon.code} (-${formatPrice(appliedCoupon.discountCents)})`
                  : "Bạn có mã giảm giá?"}
              </span>
            </span>
            <ChevronDown
              className={`size-4 text-muted-foreground transition-transform duration-150 ${
                couponPanelOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          <div
            aria-hidden={!couponPanelOpen}
            className="accordion-grid"
            data-open={couponPanelOpen ? "true" : "false"}
          >
            <div className="accordion-grid-inner">
            <div className="px-3.5 pb-3.5 pt-2 space-y-2 border-t border-border/60">
              {appliedCoupon ? (
                <div className="flex items-center justify-between p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CheckCircle2 className="size-4 text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-emerald-300 tracking-wider">
                          {appliedCoupon.code}
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-xs font-semibold bg-emerald-500/20 text-emerald-300">
                          -{formatPrice(appliedCoupon.discountCents)}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5 truncate">
                        {appliedCoupon.name}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleRemoveCoupon}
                    className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-lg border border-border bg-secondary hover:bg-secondary/80 text-xs font-medium text-foreground transition-btn cursor-pointer shrink-0"
                    title="Bỏ mã giảm giá"
                  >
                    <X className="size-3.5" />
                    <span>Bỏ mã</span>
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      type="text"
                      value={couponInput}
                      onChange={(e) => {
                        setCouponInput(e.target.value.toUpperCase())
                        if (couponError) setCouponError(null)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault()
                          handleApplyCoupon()
                        }
                      }}
                      placeholder="Nhập mã ưu đãi..."
                      aria-label="Nhập mã giảm giá"
                      className="w-full h-11 px-3.5 rounded-xl border border-border bg-card font-mono text-sm uppercase placeholder:normal-case placeholder:font-sans placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-ring/30 outline-none transition-btn"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleApplyCoupon()}
                    disabled={couponLoading || !couponInput.trim()}
                    className="px-4 h-11 rounded-xl bg-secondary hover:bg-secondary/80 border border-border text-foreground font-semibold text-xs sm:text-sm transition-btn disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    {couponLoading ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <span>Áp dụng</span>
                    )}
                  </button>
                </div>
              )}

              {couponError && (
                <p className="text-xs text-rose-400 font-medium flex items-center gap-1.5">
                  <AlertCircle className="size-3.5 shrink-0" />
                  <span>{couponError}</span>
                </p>
              )}

              {couponSuccessMessage && !couponError && (
                <p className="text-xs text-emerald-400 font-medium flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 shrink-0" />
                  <span>{couponSuccessMessage}</span>
                </p>
              )}
            </div>
            </div>
          </div>
        </div>

        {/* E. Tóm tắt thanh toán (Clean hairline summary — no nested card clutter) */}
        <div className="pt-3.5 border-t border-border/70 space-y-2 text-xs sm:text-[13px] text-muted-foreground">
          {/* Buff Token total volume breakdown */}
          {isBuffProduct && selectedUnitTokenB && totalTokenB && (
            <div className="flex items-center justify-between pb-2 mb-1 border-b border-border/60">
              <span>Tổng dung lượng nạp ({selectedUnitTokenB}B × {quantity}):</span>
              <span className="font-semibold text-primary tabular-nums">
                {totalTokenB}B Token (~{totalTokenB} tỷ)
              </span>
            </div>
          )}

          {/* Tạm tính */}
          <div className="flex items-center justify-between">
            <span>Tạm tính:</span>
            <span className="text-foreground tabular-nums font-medium">
              {formatPrice(subtotalPrice)}
            </span>
          </div>

          {/* Mã giảm giá Coupon */}
          {appliedCoupon && discountAmount > 0 && (
            <div className="flex items-center justify-between text-emerald-400 font-medium">
              <span>Mã giảm giá ({appliedCoupon.code}):</span>
              <span className="tabular-nums font-semibold">
                −{formatPrice(discountAmount)}
              </span>
            </div>
          )}

          <div className="pt-2.5 border-t border-border flex items-center justify-between">
            <span className="text-sm font-semibold text-foreground">Tổng thanh toán:</span>
            <span
              key={finalPrice}
              className="text-2xl font-bold text-foreground tracking-tight tabular-nums animate-price-flash"
            >
              {formatPrice(finalPrice)}
            </span>
          </div>
        </div>

        {/* Consent Checkbox (Clean borderless line unless validation error) */}
        <div className="pt-0.5">
          <label className={`flex items-start gap-2.5 rounded-xl transition-btn cursor-pointer select-none ${
            consentError && !consentAgreed
              ? "p-3 border border-rose-500/60 bg-rose-500/10 text-rose-200"
              : "py-1 text-muted-foreground hover:text-foreground"
          }`}>
            <input
              ref={consentInputRef}
              type="checkbox"
              checked={consentAgreed}
              onChange={(e) => {
                setConsentAgreed(e.target.checked)
                if (e.target.checked) {
                  setConsentError(false)
                  if (submitError?.includes("đồng ý")) setSubmitError(null)
                }
              }}
              className="mt-0.5 size-4 rounded border-border text-primary focus:ring-ring shrink-0 cursor-pointer accent-caramel"
            />
            <span className="text-xs leading-relaxed">
              Tôi đã đọc và đồng ý với{" "}
              <Link
                href="/dieu-khoan-dich-vu"
                target="_blank"
                className="text-primary font-semibold underline underline-offset-2 hover:text-caramel-light"
                onClick={(e) => e.stopPropagation()}
              >
                Điều khoản dịch vụ
              </Link>{" "}
              và{" "}
              <Link
                href="/chinh-sach-bao-mat"
                target="_blank"
                className="text-primary font-semibold underline underline-offset-2 hover:text-caramel-light"
                onClick={(e) => e.stopPropagation()}
              >
                Chính sách bảo mật
              </Link>{" "}
              của CAPYGO.
            </span>
          </label>
        </div>
          </>
        )}

        {/* F. Nút chính / Nút Liên Hệ Đặt Hàng */}
        {product.deliveryType === "contact" ? (
          <div className="space-y-3 pt-1">
            <a
              href={`https://zalo.me/${process.env.NEXT_PUBLIC_ZALO_PHONE_1 || "0356970964"}?text=${encodeURIComponent(
                `Chào shop CapyGo, mình cần đặt mua gói: ${product.name}${
                  selectedVariant ? ` (${selectedVariant.name})` : ""
                }`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full h-12 rounded-xl text-sm font-bold bg-sky-500 hover:bg-sky-400 active:bg-sky-600 text-white shadow-md shadow-sky-500/20 transition-btn flex items-center justify-center gap-2 cursor-pointer"
            >
              <MessageCircle className="size-5" />
              <span>Liên hệ Zalo để đặt hàng ngay</span>
            </a>
            <p className="text-xs text-center text-sky-400/90 font-medium leading-relaxed bg-sky-500/10 border border-sky-500/20 p-2.5 rounded-xl">
              Sản phẩm này được cấp theo yêu cầu riêng. Quý khách vui lòng nhắn Zalo để nhân viên kiểm tra tình trạng kho và bàn giao trực tiếp.
            </p>
          </div>
        ) : (
          <>
            <button
              ref={submitBtnRef}
              type="submit"
              disabled={loading || isOutOfStock}
              className="w-full h-12 rounded-xl text-sm font-bold bg-caramel hover:bg-caramel-light active:scale-[0.98] active:bg-[#D9955C] text-espresso shadow-sm transition-btn flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-caramel-light focus-visible:ring-offset-2 focus-visible:ring-offset-background cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="size-4 animate-spin text-espresso" />
                  <span>Đang kiểm tra nguồn hàng & tạo đơn…</span>
                </>
              ) : isOutOfStock ? (
                <span>Gói hiện đã hết hàng</span>
              ) : (
                <>
                  <span>Tiếp tục đến VietQR</span>
                  <ArrowRight className="size-4" strokeWidth={2.2} />
                </>
              )}
            </button>

            {/* Out of Stock Contact Action */}
            {isOutOfStock && (
              <a
                href={`https://zalo.me/${process.env.NEXT_PUBLIC_ZALO_PHONE_1 || "0356970964"}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-11 rounded-xl text-xs font-semibold border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 flex items-center justify-center gap-2 transition-colors active-bounce"
              >
                <MessageCircle className="size-4 text-amber-400" />
                <span>Liên hệ Zalo để đặt trước hoặc tư vấn gói</span>
              </a>
            )}

            {/* G. Hướng dẫn tiếp theo */}
            <p className="text-xs text-center text-muted-foreground leading-relaxed px-1">
              Mã QR, tài khoản nhận và nội dung chuyển khoản sẽ hiển thị ở bước tiếp theo.
            </p>
          </>
        )}

        {/* Trust Note */}
        <div className="pt-3 border-t border-border/60 flex items-center justify-center gap-4 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="size-3.5 text-primary" />
            Thông tin bàn giao hiển thị trong đơn hàng
          </span>
        </div>
      </form>

      {/* Smart Mobile Sticky Checkout Bar (auto-hides when CTA is in view or keyboard/input is focused) */}
      {!isOutOfStock && product.deliveryType !== "contact" && (
        <div
          aria-hidden={isSubmitVisible || isInputFocused}
          className={`fixed inset-x-0 bottom-0 z-30 lg:hidden border-t border-border bg-card/95 backdrop-blur-md px-4 py-3 shadow-[0_-10px_28px_-12px_rgba(0,0,0,0.8)] transition-[transform,opacity] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            !isSubmitVisible && !isInputFocused
              ? "translate-y-0 opacity-100"
              : "translate-y-full opacity-0 pointer-events-none"
          }`}
        >
          <div className="mx-auto max-w-lg flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-[11px] text-muted-foreground block leading-none">
                Tổng thanh toán
              </span>
              <span
                key={`sticky-${finalPrice}`}
                className="text-lg font-bold text-primary tabular-nums block mt-1 animate-price-flash"
              >
                {formatPrice(finalPrice)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (email.trim() && consentAgreed && (!isBuffProduct || inviteCode.trim().length >= 4)) {
                  formRef.current?.requestSubmit()
                } else {
                  formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
                  if (!email.trim()) {
                    setTimeout(() => emailInputRef.current?.focus(), 320)
                  }
                }
              }}
              className="inline-flex items-center justify-center gap-1.5 h-11 px-5 rounded-xl bg-caramel hover:bg-caramel-light active:scale-[0.97] text-espresso text-sm font-bold transition-btn shrink-0 cursor-pointer"
            >
              <span>Tiếp tục</span>
              <ArrowRight className="size-4" strokeWidth={2.25} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
