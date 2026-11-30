"use client"

import { useState, useId, useRef, useEffect } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { PriceDisplay } from "@/components/ui/price-display"
import { calculateProductPricing, type PricingVariant } from "@/lib/pricing"
import { BrandIcon } from "@/components/storefront/BrandIcons"
import { ArrowRight, AlertCircle, Info, X, MessageCircle, ShieldCheck, Zap, Sparkles, Eye } from "lucide-react"

export interface ProductCardVariant extends PricingVariant {
  id: string
  name: string
  priceCents: number
  compareAtPriceCents: number | null
  availableStock: number
  providerStock?: number | null
}

export interface ProductCardProps {
  id: string
  name: string
  slug: string
  description?: string
  images?: string[]
  groupId?: string | null
  groupName?: string
  deliveryType?: string
  fulfillmentType?: string
  statusOverride?: string
  highlights?: string[]
  conditions?: string[]
  warrantyTerms?: string | null
  noticeNotes?: string | null
  variants: ProductCardVariant[]
  className?: string
  priority?: boolean
  featured?: boolean
  viewMode?: "grid" | "list"
  onQuickView?: () => void
}

const ZALO_PHONE = (process.env.NEXT_PUBLIC_ZALO_PHONE_1 || "0356970964").replace(/\D/g, "")

function detectBrandAmbientRgb(name: string): string {
  const l = name.toLowerCase()
  if (l.includes("chatgpt") || l.includes("openai") || l.includes("codex")) return "16, 163, 127"
  if (l.includes("claude")) return "217, 119, 87"
  if (l.includes("gemini")) return "79, 134, 247"
  if (l.includes("youtube")) return "239, 68, 68"
  if (l.includes("canva") || l.includes("capcut")) return "34, 211, 238"
  if (l.includes("cursor") || l.includes("supergrok") || l.includes("grok")) return "129, 140, 248"
  return "234, 176, 103"
}

function compactVariantLabel(raw: string): string {
  const bMatch = raw.match(/(\d+\s*B)\b/i)
  if (bMatch) return bMatch[1].toUpperCase().replace(/\s+/g, "")
  const durMatch = raw.match(/(\d+\s*(?:ngày|ngay|tháng|thang|năm|nam|days?|months?|years?))/i)
  if (durMatch) {
    return durMatch[1]
      .replace(/ngày|ngay|days?/i, "N")
      .replace(/tháng|thang|months?/i, "T")
      .replace(/năm|nam|years?/i, "Y")
      .replace(/\s+/g, "")
  }
  const clean = raw.replace(/\([^)]*\)/g, "").trim()
  return clean.length > 14 ? `${clean.slice(0, 12).trim()}…` : clean
}

/**
 * Category color accent — applied ONLY to small label badge & icon placeholder.
 * - AI: purple
 * - Đồ họa & Thiết kế: teal
 * - Văn phòng & Tiện ích: blue
 */
function getCategoryAccent(groupName: string = "") {
  const norm = groupName.toLowerCase().trim()
  if (norm.includes("ai") || norm.includes("trí tuệ")) {
    return {
      badge: "text-purple-200 border-purple-400/40",
      dot: "bg-purple-400",
      iconBg: "bg-purple-500/10 text-purple-300 border-purple-500/25",
    }
  }
  if (norm.includes("đồ họa") || norm.includes("thiết kế")) {
    return {
      badge: "text-teal-200 border-teal-400/40",
      dot: "bg-teal-400",
      iconBg: "bg-teal-500/10 text-teal-300 border-teal-500/25",
    }
  }
  if (norm.includes("văn phòng") || norm.includes("tiện ích")) {
    return {
      badge: "text-blue-200 border-blue-400/40",
      dot: "bg-blue-400",
      iconBg: "bg-blue-500/10 text-blue-300 border-blue-500/25",
    }
  }
  return {
    badge: "text-foreground border-border",
    dot: "bg-primary",
    iconBg: "bg-secondary text-muted-foreground border-border",
  }
}

/**
 * Derive clear usage format from real product metadata without fabricating.
 */
function detectUsageMode(name: string, deliveryType: string): string {
  const lower = name.toLowerCase()
  if (deliveryType === "contact") return "Liên hệ đặt hàng"
  if (lower.includes("slot") || lower.includes("team")) return "Slot nhóm"
  if (lower.includes("buff") || lower.includes("bổ sung token")) return "Nạp token chính chủ"
  if (lower.includes("chính chủ")) return "Nâng cấp chính chủ"
  if (lower.includes("cấp sẵn") || lower.includes("acc cấp")) return "Tài khoản cấp sẵn"
  if (lower.includes("api ") || lower.startsWith("api")) return "API Key / Token"
  if (lower.includes("link ")) return "Link kích hoạt"
  if (deliveryType === "service") return "Dịch vụ nâng cấp"
  return "Tài khoản / Mã số"
}

/**
 * Only infer duration for single-variant products so multi-variant products never show misleading duration.
 * Explicitly avoids mistaking token/memory quantities (e.g. "50M Token", "100M") for months.
 */
function detectSingleDuration(
  name: string,
  variants: ProductCardVariant[],
  hasMultipleVariants: boolean
): string | null {
  if (hasMultipleVariants) return null
  const combined = `${name} ${variants[0]?.name || ""}`.toLowerCase()

  // 1. Vietnamese explicit duration words
  const viMatch = combined.match(/(\d+)\s*(tháng|thang|năm|nam|ngày|ngay|tuần|tuan|giờ|gio)\b/i)
  if (viMatch) {
    const num = viMatch[1]
    const unit = viMatch[2].toLowerCase()
    if (unit === "thang" || unit === "tháng") return `${num} tháng`
    if (unit === "nam" || unit === "năm") return `${num} năm`
    if (unit === "ngay" || unit === "ngày") return `${num} ngày`
    if (unit === "tuan" || unit === "tuần") return `${num} tuần`
    if (unit === "gio" || unit === "giờ") return `${num} giờ`
  }

  // 2. English full duration words (checked BEFORE shorthand m/d so "50M Token - 2 days" yields "2 ngày")
  const enFullMatch = combined.match(/\b(\d+)\s*(days?|months?|years?|weeks?|hours?)\b/i)
  if (enFullMatch) {
    const num = enFullMatch[1]
    const unit = enFullMatch[2].toLowerCase()
    if (unit.startsWith("month")) return `${num} tháng`
    if (unit.startsWith("day")) return `${num} ngày`
    if (unit.startsWith("year")) return `${num} năm`
    if (unit.startsWith("week")) return `${num} tuần`
    if (unit.startsWith("hour")) return `${num} giờ`
  }

  // 3. Shorthand like "18M" or "30D" — ONLY when not followed by token/credit/size units and within sane bounds
  const shortMatch = combined.match(/\b(\d{1,3})\s*(m|d)\b(?!\s*(?:token|tokens|credit|credits|b\b|k\b|mb|gb))/i)
  if (shortMatch) {
    const num = parseInt(shortMatch[1], 10)
    const unit = shortMatch[2].toLowerCase()
    if (unit === "m" && num >= 1 && num <= 36) return `${num} tháng`
    if (unit === "d" && num >= 1 && num <= 365) return `${num} ngày`
  }

  if (combined.includes("vĩnh viễn") || combined.includes("lifetime")) return "Vĩnh viễn"
  return null
}

/**
 * Extract a concise, single-line customer benefit from real highlights or description.
 */
function extractShortBenefit(highlights?: string[], description?: string): string | null {
  const isBareHeading = (line: string) =>
    /^(thông tin\s*&\s*quyền lợi|mô tả sản phẩm|lưu ý|hướng dẫn|bảo hành)\s*:?$/i.test(line)

  if (highlights && highlights.length > 0) {
    for (const h of highlights) {
      const clean = h.replace(/^[-*•\s#]+/, "").replace(/\*\*/g, "").trim()
      if (clean.length >= 6 && !isBareHeading(clean)) return clean
    }
  }
  if (description && description.trim()) {
    const lines = description
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-*•\s#>]+/, "").replace(/\*\*/g, "").trim())
      .filter(
        (l) =>
          l.length >= 8 &&
          !isBareHeading(l) &&
          !/^lưu ý|^hướng dẫn|^bảo hành|^chính sách bảo hành/i.test(l)
      )
    if (lines.length > 0) {
      return lines[0]
    }
  }
  return null
}

interface WarrantySummary {
  text: string
  detail: string | null
  isWarning: boolean
}

/**
 * Extract clear, honest warranty / condition summary from real product fields.
 */
function detectWarrantySummary(
  name: string,
  warrantyTerms?: string | null,
  noticeNotes?: string | null,
  hasMultipleVariants?: boolean
): WarrantySummary {
  const combined = `${name} ${warrantyTerms || ""} ${noticeNotes || ""}`.toLowerCase()

  if (
    combined.includes("kbh") ||
    combined.includes("không bảo hành") ||
    combined.includes("ko bảo hành") ||
    combined.includes("no warranty") ||
    /\(nw\)/i.test(name)
  ) {
    return {
      text: "Không bảo hành (KBH)",
      detail:
        noticeNotes?.trim() ||
        warrantyTerms?.trim() ||
        "Sản phẩm bán dạng không bảo hành (KBH). Vui lòng kiểm tra và sử dụng ngay sau khi nhận.",
      isWarning: true,
    }
  }

  const limitedMatch = name.match(/\bBH(\d+)D\b/i)
  if (limitedMatch) {
    const days = limitedMatch[1]
    return {
      text: `Bảo hành giới hạn ${days} ngày`,
      detail: warrantyTerms?.trim() || noticeNotes?.trim() || `Áp dụng bảo hành giới hạn ${days} ngày theo điều kiện gói.`,
      isWarning: true,
    }
  }

  if (warrantyTerms && warrantyTerms.trim()) {
    const firstLine = warrantyTerms.trim().split("\n")[0].replace(/^[-*•\s]+/, "").trim()
    return {
      text: firstLine.length > 48 ? `${firstLine.slice(0, 48)}…` : firstLine,
      detail: warrantyTerms.trim(),
      isWarning: false,
    }
  }

  if (hasMultipleVariants) {
    return {
      text: "Điều kiện & thời hạn theo từng gói",
      detail: noticeNotes?.trim() || null,
      isWarning: false,
    }
  }

  if (/\bbhf\b|\(fw\)/i.test(name)) {
    return {
      text: "Bảo hành theo thời hạn gói",
      detail: noticeNotes?.trim() || null,
      isWarning: false,
    }
  }

  return {
    text: "Xem điều kiện gói trong chi tiết",
    detail: noticeNotes?.trim() || null,
    isWarning: false,
  }
}

export function ProductCard({
  name,
  slug,
  description,
  images = [],
  groupName = "Chưa phân loại",
  deliveryType = "serials",
  fulfillmentType = "serials",
  statusOverride = "auto",
  highlights = [],
  warrantyTerms,
  noticeNotes,
  variants = [],
  className = "",
  featured = false,
  viewMode = "grid",
  onQuickView,
}: ProductCardProps) {
  const [imgError, setImgError] = useState(false)
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(() => {
    const firstInStock = variants.find((v) => v.availableStock > 0)
    return firstInStock?.id || variants[0]?.id || null
  })
  const popoverRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const cardRef = useRef<HTMLElement>(null)
  const spotlightRef = useRef<HTMLDivElement>(null)
  const borderGlowRef = useRef<HTMLDivElement>(null)
  const popoverId = useId()

  const handleCardPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType !== "mouse" || !cardRef.current) return
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return
    }
    const card = cardRef.current
    const rect = card.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top

    // Subtle 3D perspective micro-tilt (±3deg max) + smooth elevation
    const relX = (x / rect.width - 0.5) * 2
    const relY = (y / rect.height - 0.5) * 2
    const rotateY = (relX * 3.2).toFixed(2)
    const rotateX = (-relY * 2.8).toFixed(2)

    card.style.setProperty("--card-x", `${x}px`)
    card.style.setProperty("--card-y", `${y}px`)
    card.style.transform = `perspective(900px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) translate3d(0, -4px, 0)`

    if (spotlightRef.current) spotlightRef.current.style.opacity = "1"
    if (borderGlowRef.current) borderGlowRef.current.style.opacity = "1"
  }

  const handleCardPointerLeave = () => {
    if (cardRef.current) {
      cardRef.current.style.transform = ""
    }
    if (spotlightRef.current) spotlightRef.current.style.opacity = "0"
    if (borderGlowRef.current) borderGlowRef.current.style.opacity = "0"
  }

  const pricing = calculateProductPricing(variants, statusOverride)
  const categoryAccent = getCategoryAccent(groupName)
  const brandAmbientRgb = detectBrandAmbientRgb(name)
  const hasDistinctPrices = new Set(variants.map((v) => v.priceCents)).size > 1
  const activeInlineVariant =
    variants.find((v) => v.id === selectedVariantId) ||
    variants.find((v) => v.availableStock > 0) ||
    variants[0] ||
    null
  const isContactOnly = deliveryType === "contact"
  const isBuffProduct = fulfillmentType === "buff" || deliveryType === "buff"
  const displayPriceCents = activeInlineVariant ? activeInlineVariant.priceCents : pricing.lowestPrice
  const displayCompareCents = activeInlineVariant
    ? activeInlineVariant.compareAtPriceCents
    : pricing.comparePrice
  const showInlineVariants = !isContactOnly && !pricing.isOutOfStock && variants.length > 1 && !isBuffProduct

  const primaryImage =
    !imgError && images && images.length > 0 && images[0]?.trim()
      ? images[0].trim()
      : null

  const targetHref = isBuffProduct ? "/buff-muse" : `/product/${slug}`
  const usageMode = detectUsageMode(name, deliveryType)
  const duration = detectSingleDuration(name, variants, pricing.hasMultipleVariants)
  const shortBenefit = extractShortBenefit(highlights, description)
  const warrantySummary = detectWarrantySummary(
    name,
    warrantyTerms,
    noticeNotes,
    pricing.hasMultipleVariants
  )

  const hasDetailPopover = Boolean(
    warrantySummary.detail || (noticeNotes && noticeNotes.trim())
  )

  // Close popover on Escape or outside click/touch
  useEffect(() => {
    if (!popoverOpen) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPopoverOpen(false)
        triggerRef.current?.focus()
      }
    }

    const handlePointerOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setPopoverOpen(false)
      }
    }

    document.addEventListener("keydown", handleKeyDown)
    document.addEventListener("mousedown", handlePointerOutside)
    document.addEventListener("touchstart", handlePointerOutside)
    return () => {
      document.removeEventListener("keydown", handleKeyDown)
      document.removeEventListener("mousedown", handlePointerOutside)
      document.removeEventListener("touchstart", handlePointerOutside)
    }
  }, [popoverOpen])

  const metaLine = [
    pricing.hasMultipleVariants ? `${variants.length} gói` : duration,
    usageMode,
  ]
    .filter(Boolean)
    .join(" · ")

  if (viewMode === "list") {
    return (
      <article
        ref={cardRef}
        onPointerMove={handleCardPointerMove}
        onPointerLeave={handleCardPointerLeave}
        className={`group relative flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 rounded-2xl border bg-[#111B20] p-3.5 sm:p-4 transition-card ${
          pricing.isOutOfStock && !isContactOnly
            ? "border-[#24353D]/70 opacity-85"
            : isBuffProduct
            ? "border-[#EAB067]/50 hover:border-[#EAB067]/85"
            : "border-[#24353D] hover:border-[#364E59]"
        } ${className}`}
      >
        <div ref={borderGlowRef} aria-hidden="true" style={{ opacity: 0 }} className="card-border-glow z-20" />

        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          <Link
            href={targetHref}
            className="relative w-20 sm:w-24 h-14 sm:h-16 rounded-xl border border-[#24353D] bg-[#0A1014] overflow-hidden shrink-0 flex items-center justify-center p-1"
            tabIndex={-1}
          >
            {primaryImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={primaryImage}
                alt=""
                className="w-full h-full object-contain rounded-lg"
                onError={() => setImgError(true)}
                loading="lazy"
              />
            ) : (
              <BrandIcon name={name} className="size-6" />
            )}
          </Link>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border ${categoryAccent.badge}`}>
                <span className={`size-1.5 rounded-full ${categoryAccent.dot}`} />
                <span>{groupName}</span>
              </span>
              {isBuffProduct && !pricing.isOutOfStock ? (
                <span className="text-[10.5px] font-semibold text-[#34D399]">• Sẵn sàng bơm</span>
              ) : pricing.isOutOfStock && !isContactOnly ? (
                <span className="text-[10.5px] font-medium text-rose-300/90">• Hết hàng</span>
              ) : (
                <span className="text-[10.5px] font-medium text-[#34D399]">• Còn hàng</span>
              )}
            </div>

            <Link href={targetHref} className="block group/title">
              <h3 className="font-sans font-semibold text-sm sm:text-base text-[#F3F6F8] group-hover/title:text-[#EAB067] transition-colors truncate">
                {name}
              </h3>
            </Link>

            {showInlineVariants ? (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {variants.slice(0, 4).map((v) => {
                  const isActiveVar = activeInlineVariant?.id === v.id
                  const isVarOut = v.availableStock <= 0
                  return (
                    <button
                      key={v.id}
                      type="button"
                      disabled={isVarOut}
                      onClick={() => setSelectedVariantId(v.id)}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-medium border transition-btn cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        isActiveVar
                          ? "bg-[#EAB067] text-[#0E161B] border-[#EAB067] font-bold"
                          : "bg-[#0A1014] text-[#9BAAB2] border-[#24353D] hover:border-[#3A525E] hover:text-white"
                      }`}
                    >
                      {compactVariantLabel(v.name)}
                    </button>
                  )
                })}
              </div>
            ) : (
              (shortBenefit || metaLine) && (
                <p className="text-xs text-[#9BAAB2] truncate">{shortBenefit || metaLine}</p>
              )
            )}
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-dashed border-[#24353D] shrink-0">
          <div key={activeInlineVariant?.id || "list-price"} className="animate-price-flash">
            <PriceDisplay
              priceCents={displayPriceCents}
              compareAtPriceCents={displayCompareCents}
              prefix={!showInlineVariants && hasDistinctPrices ? "Từ" : undefined}
              size="sm"
            />
          </div>

          <div className="flex items-center gap-1.5">
            {onQuickView && (
              <button
                type="button"
                onClick={onQuickView}
                aria-label={`Xem nhanh ${name}`}
                className="size-9 rounded-xl border border-[#24353D] bg-[#18252B] text-[#9BAAB2] hover:text-[#EAB067] hover:border-[#EAB067]/50 flex items-center justify-center transition-btn cursor-pointer"
              >
                <Eye className="size-4" />
              </button>
            )}
            {isContactOnly ? (
              <Button
                asChild
                variant="outline"
                className="h-9 px-3.5 rounded-xl text-xs font-semibold border-border hover:border-primary/50 hover:bg-secondary text-foreground transition-btn shrink-0"
              >
                <a
                  href={`https://zalo.me/${ZALO_PHONE}?text=${encodeURIComponent(
                    `Chào shop CapyGo, mình cần tư vấn đặt mua gói: ${name}`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Liên hệ Zalo tư vấn mua ${name}`}
                >
                  <MessageCircle className="size-3.5 text-primary" />
                  <span>Liên hệ</span>
                </a>
              </Button>
            ) : pricing.isOutOfStock ? (
              <Button
                asChild
                variant="outline"
                className="h-9 px-3.5 rounded-xl text-xs font-medium border-border/80 text-muted-foreground hover:text-foreground hover:bg-secondary transition-btn shrink-0"
              >
                <a
                  href={`https://zalo.me/${ZALO_PHONE}?text=${encodeURIComponent(
                    `Chào shop CapyGo, mình muốn hỏi khi nào có hàng gói: ${name}`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Liên hệ Zalo hỏi hàng ${name}`}
                >
                  <span>Hỏi hàng</span>
                </a>
              </Button>
            ) : (
              <Button
                asChild
                className={
                  isBuffProduct || featured
                    ? "h-9 px-4 rounded-xl text-xs font-bold bg-[#EAB067] text-[#0E161B] hover:bg-[#F4C483]"
                    : "h-9 px-4 rounded-xl text-xs font-semibold bg-[#18252B] text-[#F3F6F8] border border-[#24353D] hover:bg-[#EAB067] hover:text-[#0E161B] hover:border-transparent"
                }
              >
                <Link href={targetHref}>
                  <span>{isBuffProduct ? "Buff ngay" : "Chọn gói"}</span>
                  <ArrowRight className="size-3.5" />
                </Link>
              </Button>
            )}
          </div>
        </div>
      </article>
    )
  }

  return (
    <article
      ref={cardRef}
      onPointerMove={handleCardPointerMove}
      onPointerLeave={handleCardPointerLeave}
      className={`group relative flex flex-col justify-between h-full rounded-2xl border bg-[#111B20] transition-card ${
        pricing.isOutOfStock && !isContactOnly
          ? "border-[#24353D]/70 opacity-85 hover:border-[#24353D]"
          : isBuffProduct
          ? "border-[#EAB067]/50 hover:border-[#EAB067]/85 shadow-[0_10px_28px_-14px_rgba(234,176,103,0.2)]"
          : featured
          ? "border-[#EAB067]/40 hover:border-[#EAB067]/75 shadow-[0_10px_28px_-14px_rgba(0,0,0,0.75)]"
          : "border-[#24353D] hover:border-[#364E59] hover:shadow-[0_16px_36px_-18px_rgba(0,0,0,0.85)]"
      } ${className}`}
    >
      {/* 1px Cursor-Tracking Caramel Border Glow Ring (desktop pointer: fine) */}
      <div
        ref={borderGlowRef}
        aria-hidden="true"
        style={{ opacity: 0 }}
        className="card-border-glow z-20"
      />

      {/* Volumetric Inner Caramel Spotlight (clipped to card radius without clipping popovers) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-2xl overflow-hidden"
      >
        <div
          ref={spotlightRef}
          style={{
            opacity: 0,
            background: `radial-gradient(280px circle at var(--card-x, 50%) var(--card-y, 50%), rgba(${brandAmbientRgb}, 0.16), rgba(24, 37, 43, 0.25) 45%, transparent 72%)`,
          }}
          className="absolute inset-0 transition-opacity duration-200"
        />
      </div>
      {/* Top Section */}
      <div className="flex flex-col flex-1">
        {/* 1. Unified 16:9 Full-Bleed Media Frame */}
        <div className="p-2 pb-0 sm:p-3 sm:pb-0">
          <div
            className={`relative aspect-[16/9] w-full overflow-hidden rounded-xl border ${
              (featured || isBuffProduct) && !pricing.isOutOfStock
                ? "bg-[#0A1014] border-[#EAB067]/35"
                : "bg-[#0A1014] border-[#24353D]"
            }`}
          >
            <Link
              href={targetHref}
              className="block w-full h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              tabIndex={-1}
              aria-hidden="true"
            >
              {primaryImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={primaryImage}
                  alt=""
                  className="w-full h-full object-cover transition-transform duration-[220ms] ease-out group-hover:scale-[1.03]"
                  onError={() => setImgError(true)}
                  loading="lazy"
                />
              ) : (
                <div className="relative w-full h-full flex flex-col items-center justify-center gap-1.5 p-3 sm:p-4 bg-gradient-to-br from-[#142026] via-[#0E171C] to-[#0A1014]">
                  <div
                    className={`size-11 sm:size-13 rounded-xl flex items-center justify-center border shadow-inner ${categoryAccent.iconBg}`}
                  >
                    <BrandIcon name={name} className="size-5 sm:size-6" />
                  </div>
                  <span className="text-[10px] font-medium text-[#9BAAB2] tracking-wide uppercase">
                    {groupName}
                  </span>
                </div>
              )}
            </Link>

            {/* Soft inner vignette so bright third-party logos sit recessed in dark frame */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 shadow-[inset_0_0_24px_rgba(10,16,20,0.35)]"
            />

            {/* Diagonal Glass Sheen Sweep on Hover */}
            <div aria-hidden="true" className="card-media-sheen" />

            {/* Subtle Category Label (top-left) */}
            <span
              className={`absolute top-1.5 left-1.5 sm:top-2 sm:left-2 inline-flex items-center gap-1 sm:gap-1.5 text-[10px] sm:text-[11px] font-medium px-1.5 sm:px-2 py-0.5 rounded-md border bg-[#0A1014]/90 backdrop-blur-xs ${categoryAccent.badge} pointer-events-none`}
            >
              <span className={`size-1.5 rounded-full shrink-0 ${categoryAccent.dot}`} aria-hidden="true" />
              <span className="max-w-[92px] sm:max-w-[130px] truncate">{groupName}</span>
            </span>

            {/* Buff Auto-API Highlight Badge (top-right) */}
            {isBuffProduct && !pricing.isOutOfStock ? (
              <span className="absolute top-1.5 right-1.5 sm:top-2 sm:right-2 inline-flex items-center gap-1 text-[9.5px] sm:text-[10.5px] font-bold uppercase tracking-wide px-1.5 sm:px-2 py-0.5 rounded-md border border-[#EAB067]/45 bg-[#0E161B]/95 text-[#EAB067] shadow-sm pointer-events-none">
                <Zap className="size-2.5 sm:size-3 text-[#EAB067] shrink-0" aria-hidden="true" />
                <span>AUTO API 24/7</span>
              </span>
            ) : (
              onQuickView && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    onQuickView()
                  }}
                  aria-label={`Xem nhanh ${name}`}
                  title={`Xem nhanh ${name}`}
                  className="hidden sm:inline-flex items-center gap-1 absolute top-2 right-2 px-2 py-1 rounded-md border border-[#24353D] bg-[#0A1014]/90 text-[10.5px] font-medium text-[#F3F6F8] opacity-0 translate-y-0.5 group-hover:opacity-100 group-hover:translate-y-0 hover:border-[#EAB067]/60 hover:text-[#EAB067] transition-all duration-150 cursor-pointer z-20"
                >
                  <Eye className="size-3" />
                  <span>Xem nhanh</span>
                </button>
              )
            )}

            {/* Slide-up Quick-Peek Metadata Bar on Hover */}
            <div
              aria-hidden="true"
              className="hidden sm:flex pointer-events-none absolute inset-x-0 bottom-0 items-center justify-between px-2.5 py-1.5 bg-gradient-to-t from-[#0A1014]/95 via-[#0A1014]/80 to-transparent translate-y-full group-hover:translate-y-0 transition-transform duration-200 ease-out text-[10.5px] text-[#EAB067] font-medium"
            >
              <span className="truncate">{metaLine || "Giao dịch tự động"}</span>
              <span className="shrink-0 text-[#F3F6F8]/80">
                {pricing.hasMultipleVariants ? `${variants.length} gói` : "Chi tiết →"}
              </span>
            </div>
          </div>
        </div>

        {/* 2. Content Body — Consistent Reading Order (compact on 2-col mobile) */}
        <div className="flex flex-col flex-1 px-2.5 pt-2.5 pb-2 sm:px-4 sm:pt-3.5 sm:pb-3 gap-1 sm:gap-1.5">
          {/* Product Name (fixed 2-line box height so adjacent cards align pixel-perfect) */}
          <Link
            href={targetHref}
            title={name}
            className="block group/title focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
          >
            <h3 className="font-sans font-semibold text-[13px] sm:text-base text-foreground group-hover/title:text-primary transition-colors duration-150 leading-[1.35] line-clamp-2 h-[35px] sm:h-[44px] break-words">
              {name}
            </h3>
          </Link>

          {/* Single clean metadata/benefit line OR Inline Variant Switcher for instant realtime price preview */}
          {showInlineVariants ? (
            <div className="hidden sm:flex flex-wrap items-center gap-1 pt-0.5">
              {variants.slice(0, 3).map((v) => {
                const isActiveVar = activeInlineVariant?.id === v.id
                const isVarOut = v.availableStock <= 0
                return (
                  <button
                    key={v.id}
                    type="button"
                    disabled={isVarOut}
                    onClick={() => setSelectedVariantId(v.id)}
                    className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium border transition-btn cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      isActiveVar
                        ? "bg-[#EAB067]/18 text-[#EAB067] border-[#EAB067]/60 font-semibold"
                        : "bg-[#0A1014] text-[#9BAAB2] border-[#24353D] hover:border-[#3A525E] hover:text-white"
                    }`}
                  >
                    {compactVariantLabel(v.name)}
                  </button>
                )
              })}
              {variants.length > 3 && onQuickView && (
                <button
                  type="button"
                  onClick={onQuickView}
                  className="px-1.5 py-0.5 rounded-md text-[10px] font-medium text-[#9BAAB2] hover:text-[#EAB067] cursor-pointer"
                >
                  +{variants.length - 3}
                </button>
              )}
            </div>
          ) : (
            (shortBenefit || metaLine) && (
              <p className="hidden sm:block text-xs text-white/55 leading-snug line-clamp-1">
                {shortBenefit || metaLine}
              </p>
            )
          )}

          {/* Warranty & Stock Status Row */}
          <div className="relative flex items-center justify-between gap-2 pt-0.5 sm:pt-1 mt-auto">
            <div className="hidden sm:flex items-center gap-1 min-w-0 max-w-full">
              {isBuffProduct ? (
                <div className="inline-flex items-center gap-1 text-[10.5px] sm:text-xs leading-snug min-w-0 text-primary/90 font-medium">
                  <Sparkles className="size-3 text-primary shrink-0" aria-hidden="true" />
                  <span className="truncate">Tùy chọn 1B–31B theo Mã mời</span>
                </div>
              ) : (
                <div
                  className={`inline-flex items-center gap-1 text-[10.5px] sm:text-xs leading-snug min-w-0 ${
                    warrantySummary.isWarning
                      ? "text-amber-300 font-medium"
                      : "text-muted-foreground"
                  }`}
                >
                  {warrantySummary.isWarning ? (
                    <AlertCircle className="size-3 text-amber-400 shrink-0" aria-hidden="true" />
                  ) : (
                    <ShieldCheck className="size-3 text-muted-foreground/80 shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">{warrantySummary.text}</span>
                </div>
              )}

              {hasDetailPopover && (
                <button
                  ref={triggerRef}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    setPopoverOpen((prev) => !prev)
                  }}
                  aria-expanded={popoverOpen}
                  aria-controls={popoverId}
                  aria-label={`Xem điều kiện gói ${name}`}
                  className="inline-flex items-center justify-center size-5 sm:size-6 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary transition-btn shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Info className="size-3 sm:size-3.5" />
                </button>
              )}
            </div>

            {/* Clean Inline Stock Indicator */}
            {isContactOnly ? (
              <span className="inline-flex items-center gap-1 text-[10.5px] sm:text-[11px] font-medium text-muted-foreground shrink-0">
                <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
                Liên hệ
              </span>
            ) : pricing.isOutOfStock ? (
              <span className="inline-flex items-center gap-1 text-[10.5px] sm:text-[11px] font-medium text-rose-300/90 shrink-0">
                <span className="size-1.5 rounded-full bg-rose-400" aria-hidden="true" />
                Hết hàng
              </span>
            ) : isBuffProduct ? (
              <span className="inline-flex items-center gap-1 text-[10.5px] sm:text-[11px] font-semibold text-emerald-400 shrink-0">
                <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
                Sẵn sàng bơm
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[10.5px] sm:text-[11px] font-medium text-emerald-400 shrink-0">
                <span className="size-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                Còn hàng
              </span>
            )}

            {/* Unclipped Accessible Popover */}
            {popoverOpen && hasDetailPopover && (
              <div
                id={popoverId}
                ref={popoverRef}
                role="dialog"
                aria-label={`Điều kiện ${name}`}
                className="absolute bottom-full left-0 right-0 mb-2 z-30 p-3.5 rounded-xl border border-border bg-popover shadow-lg text-xs text-popover-foreground animate-fade-in"
              >
                <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-border">
                  <span className="font-semibold text-foreground">Điều kiện &amp; Bảo hành</span>
                  <button
                    type="button"
                    onClick={() => {
                      setPopoverOpen(false)
                      triggerRef.current?.focus()
                    }}
                    className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary transition-btn"
                    aria-label="Đóng"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
                <p className="text-muted-foreground leading-relaxed whitespace-pre-line">
                  {warrantySummary.detail || noticeNotes}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Footer: Single-line price + crisp pill CTA separated by subtle dashed divider */}
      <div className="px-2.5 py-2.5 sm:px-4 sm:py-3 border-t border-dashed border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
        <div
          key={activeInlineVariant?.id || "grid-price"}
          className="min-w-0 h-5 sm:h-auto flex items-center animate-price-flash"
        >
          <PriceDisplay
            priceCents={displayPriceCents}
            compareAtPriceCents={displayCompareCents}
            prefix={!showInlineVariants && hasDistinctPrices ? "Từ" : undefined}
            size="sm"
          />
        </div>

        {/* Action Button */}
        {isContactOnly ? (
          <Button
            asChild
            variant="outline"
            className="w-full sm:w-auto h-8 sm:h-9 px-3 sm:px-3.5 rounded-xl text-[11px] sm:text-xs font-semibold border-border hover:border-primary/50 hover:bg-secondary text-foreground transition-btn shrink-0"
          >
            <a
              href={`https://zalo.me/${ZALO_PHONE}?text=${encodeURIComponent(
                `Chào shop CapyGo, mình cần tư vấn đặt mua gói: ${name}`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Liên hệ Zalo tư vấn mua ${name}`}
            >
              <MessageCircle className="size-3.5 text-primary" />
              <span>Liên hệ</span>
            </a>
          </Button>
        ) : pricing.isOutOfStock ? (
          <Button
            asChild
            variant="outline"
            className="w-full sm:w-auto h-8 sm:h-9 px-3 rounded-xl text-[11px] sm:text-xs font-medium border-border/80 text-muted-foreground hover:text-foreground hover:bg-secondary transition-btn shrink-0"
          >
            <a
              href={`https://zalo.me/${ZALO_PHONE}?text=${encodeURIComponent(
                `Chào shop CapyGo, mình muốn hỏi khi nào có hàng gói: ${name}`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Liên hệ Zalo hỏi hàng ${name}`}
            >
              <span>Hỏi hàng</span>
            </a>
          </Button>
        ) : (
          <Button
            asChild
            variant={featured || isBuffProduct ? "default" : "secondary"}
            className={
              featured || isBuffProduct
                ? "w-full sm:w-auto h-8 sm:h-9 px-3.5 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold bg-[#EAB067] text-[#0E161B] hover:bg-[#F4C483] transition-btn shrink-0"
                : "w-full sm:w-auto h-8 sm:h-9 px-3.5 sm:px-4 rounded-xl text-[11px] sm:text-xs font-semibold bg-[#18252B] text-[#F3F6F8] border border-[#24353D] hover:border-transparent hover:bg-[#EAB067] hover:text-[#0E161B] transition-btn shrink-0"
            }
          >
            <Link href={targetHref}>
              {isBuffProduct ? (
                <>
                  <Zap className="size-3.5 shrink-0" strokeWidth={2.2} />
                  <span>Buff ngay</span>
                </>
              ) : (
                <>
                  <span>Chọn gói</span>
                  <ArrowRight
                    className="size-3.5 transition-transform duration-[150ms] ease-out group-hover:translate-x-[3px]"
                    strokeWidth={2.2}
                  />
                </>
              )}
            </Link>
          </Button>
        )}
      </div>
    </article>
  )
}
