"use client"

import { useState } from "react"
import Link from "next/link"
import {
  Flame,
  Sparkles,
  AlertTriangle,
  Megaphone,
  Copy,
  Check,
  X,
  ArrowRight,
  ExternalLink,
} from "lucide-react"
import type { AnnouncementPreset, AnnouncementFrequency } from "@/lib/announcements"

export interface AnnouncementVisualItem {
  title: string
  content: string
  preset: AnnouncementPreset
  badgeText?: string | null
  ctaLabel?: string | null
  ctaUrl?: string | null
  couponCode?: string | null
  frequency?: AnnouncementFrequency
}

export const PRESET_CONFIG: Record<
  AnnouncementPreset,
  {
    label: string
    defaultBadge: string
    icon: typeof Flame
    topBarBg: string
    topBarBorder: string
    badgeClass: string
    accentBar: string
    popupBorder: string
    ctaClass: string
    iconWrap: string
  }
> = {
  hot: {
    label: "Tin HOT / Sale",
    defaultBadge: "HOT",
    icon: Flame,
    topBarBg: "bg-gradient-to-r from-[#2A1D15] via-[#342116] to-[#2A1D15]",
    topBarBorder: "border-b border-[#E6A66F]/30",
    badgeClass: "bg-[#E6A66F]/20 text-[#F5C596] border border-[#E6A66F]/40",
    accentBar: "from-[#E6A66F] via-[#F2B880] to-[#C87D4B]",
    popupBorder: "border-[#E6A66F]/35",
    ctaClass: "bg-[#E6A66F] hover:bg-[#EDAFA0] text-[#1A1410] font-semibold",
    iconWrap: "bg-[#E6A66F]/15 text-[#F5C596] border border-[#E6A66F]/30",
  },
  update: {
    label: "Cập nhật mới",
    defaultBadge: "MỚI",
    icon: Sparkles,
    topBarBg: "bg-gradient-to-r from-[#12241F] via-[#152D26] to-[#12241F]",
    topBarBorder: "border-b border-emerald-400/25",
    badgeClass: "bg-emerald-500/20 text-emerald-300 border border-emerald-400/35",
    accentBar: "from-emerald-400 via-teal-300 to-emerald-500",
    popupBorder: "border-emerald-400/30",
    ctaClass: "bg-emerald-400 hover:bg-emerald-300 text-[#0C1915] font-semibold",
    iconWrap: "bg-emerald-500/15 text-emerald-300 border border-emerald-400/30",
  },
  warning: {
    label: "Bảo trì / Lưu ý",
    defaultBadge: "LƯU Ý",
    icon: AlertTriangle,
    topBarBg: "bg-gradient-to-r from-[#2A1914] via-[#361D17] to-[#2A1914]",
    topBarBorder: "border-b border-amber-500/35",
    badgeClass: "bg-amber-500/20 text-amber-300 border border-amber-400/40",
    accentBar: "from-amber-400 via-orange-400 to-red-400",
    popupBorder: "border-amber-500/35",
    ctaClass: "bg-amber-400 hover:bg-amber-300 text-[#1C120C] font-semibold",
    iconWrap: "bg-amber-500/15 text-amber-300 border border-amber-400/30",
  },
  info: {
    label: "Thông báo chung",
    defaultBadge: "THÔNG BÁO",
    icon: Megaphone,
    topBarBg: "bg-gradient-to-r from-[#1E1B18] via-[#26211D] to-[#1E1B18]",
    topBarBorder: "border-b border-[#D6C2AE]/20",
    badgeClass: "bg-[#D6C2AE]/15 text-[#FAF4ED] border border-[#D6C2AE]/30",
    accentBar: "from-[#D6C2AE] via-[#E6A66F] to-[#B08968]",
    popupBorder: "border-[#D6C2AE]/25",
    ctaClass: "bg-[#FAF4ED] hover:bg-[#EFE4D8] text-[#1C1815] font-semibold",
    iconWrap: "bg-[#D6C2AE]/15 text-[#FAF4ED] border border-[#D6C2AE]/25",
  },
}

function isExternalUrl(url: string) {
  return /^https?:\/\//i.test(url)
}

export function AnnouncementTopBarCard({
  item,
  onDismiss,
  isPreview = false,
}: {
  item: AnnouncementVisualItem
  onDismiss?: () => void
  isPreview?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const theme = PRESET_CONFIG[item.preset] || PRESET_CONFIG.hot
  const Icon = theme.icon
  const badge = item.badgeText?.trim() || theme.defaultBadge

  const handleCopy = async () => {
    if (!item.couponCode) return
    try {
      await navigator.clipboard.writeText(item.couponCode)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // ignore clipboard errors in restricted contexts
    }
  }

  return (
    <div className={`${theme.topBarBg} ${theme.topBarBorder} text-[#FAF4ED] w-full`}>
      <div className="max-w-7xl mx-auto px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold tracking-wide shrink-0 ${theme.badgeClass}`}
          >
            <Icon className="w-3 h-3" />
            {badge}
          </span>
          <p className="truncate sm:whitespace-normal text-[#FAF4ED]/95 leading-snug">
            <strong className="font-semibold text-[#FAF4ED]">{item.title || "Tiêu đề thông báo"}</strong>
            {item.content ? (
              <span className="text-[#FAF4ED]/80"> — {item.content.replace(/\s+/g, " ")}</span>
            ) : null}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {item.couponCode ? (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-black/35 hover:bg-black/50 border border-dashed border-[#E6A66F]/50 text-[#F5C596] font-mono text-xs transition-colors"
              title="Bấm để sao chép mã giảm giá"
            >
              <span>{item.couponCode}</span>
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          ) : null}

          {item.ctaLabel && item.ctaUrl ? (
            isPreview ? (
              <span className={`inline-flex items-center gap-1 px-3 py-1 rounded-md text-xs ${theme.ctaClass}`}>
                {item.ctaLabel}
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            ) : isExternalUrl(item.ctaUrl) ? (
              <a
                href={item.ctaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-md text-xs transition-colors ${theme.ctaClass}`}
              >
                {item.ctaLabel}
                <ExternalLink className="w-3 h-3" />
              </a>
            ) : (
              <Link
                href={item.ctaUrl}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-md text-xs transition-colors ${theme.ctaClass}`}
              >
                {item.ctaLabel}
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )
          ) : null}

          {onDismiss ? (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Đóng thanh thông báo"
              className="p-1 rounded-md text-[#FAF4ED]/60 hover:text-[#FAF4ED] hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}

export function AnnouncementPopupCard({
  item,
  onDismiss,
  isPreview = false,
}: {
  item: AnnouncementVisualItem
  onDismiss?: () => void
  isPreview?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const theme = PRESET_CONFIG[item.preset] || PRESET_CONFIG.hot
  const Icon = theme.icon
  const badge = item.badgeText?.trim() || theme.defaultBadge

  const handleCopy = async () => {
    if (!item.couponCode) return
    try {
      await navigator.clipboard.writeText(item.couponCode)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // ignore
    }
  }

  const dismissLabel =
    item.frequency === "daily"
      ? "Đã hiểu (ẩn 24h)"
      : item.frequency === "always"
        ? "Đóng"
        : "Đã hiểu, không hiện lại"

  return (
    <div
      className={`relative w-full max-w-md rounded-2xl bg-[#1A1715] border ${theme.popupBorder} shadow-2xl overflow-hidden text-[#FAF4ED]`}
    >
      {/* Top accent strip */}
      <div className={`h-1.5 w-full bg-gradient-to-r ${theme.accentBar}`} />

      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${theme.iconWrap}`}>
              <Icon className="w-5 h-5" />
            </div>
            <div>
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold tracking-wide ${theme.badgeClass}`}
              >
                {badge}
              </span>
              <h3 className="text-base sm:text-lg font-bold text-[#FAF4ED] mt-1 leading-snug">
                {item.title || "Tiêu đề thông báo"}
              </h3>
            </div>
          </div>

          {onDismiss ? (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Đóng thông báo"
              className="p-1.5 rounded-lg text-[#FAF4ED]/60 hover:text-[#FAF4ED] hover:bg-white/10 transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          ) : null}
        </div>

        <div className="mt-4 text-sm text-[#FAF4ED]/85 leading-relaxed whitespace-pre-line break-words">
          {item.content || "Nội dung thông báo sẽ hiển thị tại đây..."}
        </div>

        {item.couponCode ? (
          <div className="mt-4 flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-black/35 border border-dashed border-[#E6A66F]/45">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-[#FAF4ED]/55">Mã ưu đãi</div>
              <div className="font-mono text-sm font-bold text-[#F5C596] tracking-wider">{item.couponCode}</div>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-[#FAF4ED] transition-colors"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Đã copy</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy mã</span>
                </>
              )}
            </button>
          </div>
        ) : null}

        <div className="mt-5 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onDismiss}
            className="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium text-[#FAF4ED]/75 hover:text-[#FAF4ED] hover:bg-white/10 border border-white/10 transition-colors"
          >
            {dismissLabel}
          </button>

          {item.ctaLabel && item.ctaUrl ? (
            isPreview ? (
              <span
                className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs sm:text-sm ${theme.ctaClass}`}
              >
                {item.ctaLabel}
                <ArrowRight className="w-4 h-4" />
              </span>
            ) : isExternalUrl(item.ctaUrl) ? (
              <a
                href={item.ctaUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onDismiss}
                className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs sm:text-sm transition-colors ${theme.ctaClass}`}
              >
                {item.ctaLabel}
                <ExternalLink className="w-4 h-4" />
              </a>
            ) : (
              <Link
                href={item.ctaUrl}
                onClick={onDismiss}
                className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs sm:text-sm transition-colors ${theme.ctaClass}`}
              >
                {item.ctaLabel}
                <ArrowRight className="w-4 h-4" />
              </Link>
            )
          ) : null}
        </div>
      </div>
    </div>
  )
}
