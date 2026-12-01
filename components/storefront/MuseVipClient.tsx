"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { MuseVipPackageConfig } from "@/lib/muse-vip-config"
import { formatPrice } from "@/lib/utils"
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Info,
  KeyRound,
  Mail,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react"

interface MuseVipClientProps {
  isEnabled: boolean
  productName: string
  packages: MuseVipPackageConfig[]
}

const RAW_ZALO_PHONE = process.env.NEXT_PUBLIC_ZALO_PHONE_1 || "0356970964"
const ZALO_PHONE = RAW_ZALO_PHONE.replace(/\D/g, "") || "0356970964"

const GUIDE_STEPS = [
  {
    step: "01",
    title: "Chọn gói muốn tạo",
    description:
      "Chọn gói Tạo Tài Khoản Muse Trắng (Chính chủ) hoặc gói kèm sẵn Buff 30B Token phù hợp với nhu cầu của bạn.",
    icon: Sparkles,
  },
  {
    step: "02",
    title: "Nhắn Zalo Admin & gửi Gmail của bạn",
    description:
      "Bấm nút Nhắn Zalo Tạo Acc Ngay ở khung bên phải để gửi nhanh thông tin gói đã chọn cùng địa chỉ Gmail muốn đăng ký.",
    icon: MessageCircle,
  },
  {
    step: "03",
    title: "Cung cấp mã OTP 6 số gửi về Gmail khi được yêu cầu",
    description:
      "Khi Admin tiến hành tạo tài khoản, hệ thống Muse sẽ gửi mã xác thực OTP 6 số về hộp thư Gmail của bạn (kiểm tra cả mục Thư rác / Quảng cáo).",
    icon: KeyRound,
  },
  {
    step: "04",
    title: "Nhận tài khoản chính chủ & kiểm tra số dư",
    description:
      "Hoàn tất xác thực trong vài phút. Bạn đăng nhập bằng chính Gmail của mình và kiểm tra trạng thái tài khoản / Token (nếu chọn gói kèm Buff 30B).",
    icon: ShieldCheck,
  },
] as const

export function MuseVipClient({
  isEnabled: _isEnabled,
  productName,
  packages,
}: MuseVipClientProps) {
  const [selectedKey, setSelectedKey] = useState<string>(
    packages[0]?.key || ""
  )

  const selectedPackage = useMemo(() => {
    return packages.find((pkg) => pkg.key === selectedKey) || packages[0]
  }, [packages, selectedKey])

  const zaloMessage = useMemo(() => {
    if (!selectedPackage) {
      return `Chào shop CapyGo, mình muốn tư vấn tạo tài khoản ${productName}.`
    }
    return `Chào shop CapyGo, mình muốn tạo tài khoản Muse chính chủ gói: ${selectedPackage.name} (${formatPrice(selectedPackage.priceCents)})`
  }, [productName, selectedPackage])

  const zaloHref = useMemo(() => {
    return `https://zalo.me/${ZALO_PHONE}?text=${encodeURIComponent(zaloMessage)}`
  }, [zaloMessage])

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left column: Packages + Step-by-step Guide */}
      <div className="lg:col-span-7 space-y-5">
        {/* 1. Bảng gói Tạo Acc Chính Chủ */}
        <section className="rounded-2xl border border-white/10 bg-[#111c1e] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-heading font-bold text-base sm:text-lg text-white flex items-center gap-2">
              <Sparkles className="size-4 text-primary" />
              <span>1. Bảng gói Tạo Acc Chính Chủ</span>
            </h2>
            <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/10 text-white/60">
              {packages.length} gói tham khảo
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3">
            {packages.map((pkg) => {
              const isSelected = pkg.key === selectedPackage?.key
              return (
                <button
                  key={pkg.key}
                  type="button"
                  onClick={() => setSelectedKey(pkg.key)}
                  className={`w-full text-left rounded-xl border p-4 transition-all ${
                    isSelected
                      ? "border-primary bg-primary/[0.08]"
                      : "border-white/10 bg-[#182528]/70 hover:border-white/20 hover:bg-[#182528]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-heading font-bold text-sm sm:text-base text-white">
                          {pkg.name}
                        </span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-400/20">
                          {pkg.badge}
                        </span>
                        {isSelected && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/30">
                            <CheckCircle2 className="size-3" />
                            Đang chọn
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-white/60 leading-relaxed">
                        {pkg.description}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-heading font-bold text-base sm:text-lg text-primary">
                        {formatPrice(pkg.priceCents)}
                      </div>
                      {pkg.compareAtPriceCents !== null &&
                        pkg.compareAtPriceCents > pkg.priceCents && (
                          <div className="text-[11px] text-white/35 line-through">
                            {formatPrice(pkg.compareAtPriceCents)}
                          </div>
                        )}
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        </section>

        {/* 2. Hướng dẫn quy trình tạo tài khoản */}
        <section className="rounded-2xl border border-white/10 bg-[#111c1e] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-heading font-bold text-base sm:text-lg text-white flex items-center gap-2">
              <Mail className="size-4 text-primary" />
              <span>2. Hướng dẫn quy trình tạo tài khoản</span>
            </h2>
            <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-400/20 text-emerald-300">
              Hỗ trợ trực tiếp qua Zalo
            </span>
          </div>

          <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.07] p-3.5 text-xs text-amber-100/90 flex items-start gap-2.5">
            <KeyRound className="size-4 text-primary shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Tài khoản được đăng ký trực tiếp trên <strong>Gmail chính chủ</strong> của bạn. Vui lòng chuẩn bị sẵn Gmail chưa từng đăng ký Muse AI và giữ liên hệ trên Zalo để gửi mã OTP 6 số khi Admin thao tác.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3">
            {GUIDE_STEPS.map((item) => {
              const Icon = item.icon
              return (
                <div
                  key={item.step}
                  className="rounded-xl border border-white/10 bg-[#182528]/70 p-4 flex items-start gap-3.5"
                >
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 font-heading text-xs font-bold text-primary">
                    {item.step}
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-heading font-semibold text-sm text-white flex items-center gap-1.5">
                      <Icon className="size-3.5 text-primary/90 shrink-0" />
                      <span>{item.title}</span>
                    </h3>
                    <p className="text-xs text-white/65 leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </div>

      {/* Right column: Summary & Zalo Contact Card */}
      <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-4">
        <div className="rounded-2xl border border-white/10 bg-[#111c1e] p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-heading font-bold text-lg text-white">
              Liên hệ tạo tài khoản
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 border border-primary/25 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
              <MessageCircle className="size-3" />
              <span>Zalo Admin</span>
            </span>
          </div>

          <div className="space-y-2.5 text-sm border-y border-white/10 py-4">
            <div className="flex items-start justify-between gap-3">
              <span className="text-white/55 shrink-0">Gói đã chọn:</span>
              <span className="text-white font-medium text-right">
                {selectedPackage?.name || "-"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-white/55">Giá tham khảo:</span>
              <span className="font-heading font-bold text-lg text-primary">
                {formatPrice(selectedPackage?.priceCents || 0)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-white/55">Hình thức:</span>
              <span className="text-emerald-400 text-xs font-medium">
                Admin hỗ trợ trực tiếp qua Zalo
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-white/55">SĐT / Zalo Admin:</span>
              <span className="text-white font-mono text-xs font-semibold">
                {ZALO_PHONE}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#182528]/70 p-3 space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-white/45">
              Tin nhắn điền sẵn khi bấm Zalo
            </div>
            <p className="text-xs text-white/80 leading-relaxed break-words">
              “{zaloMessage}”
            </p>
          </div>

          <a
            href={zaloHref}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-3.5 px-5 rounded-xl bg-primary text-[#0c1517] font-heading font-bold text-sm hover:bg-primary/90 active:scale-[0.99] transition-all flex items-center justify-center gap-2"
          >
            <MessageCircle className="size-4" />
            <span>Nhắn Zalo Tạo Acc Ngay</span>
            <ExternalLink className="size-3.5" />
          </a>

          <div className="pt-1 border-t border-white/10">
            <Link
              href="/buff-muse"
              className="w-full rounded-xl border border-white/10 bg-[#182528]/60 hover:bg-[#182528] hover:border-white/20 px-4 py-3 text-xs text-white/80 transition-colors flex items-center justify-between gap-2"
            >
              <span className="flex items-center gap-2">
                <Zap className="size-3.5 text-primary shrink-0" />
                <span>Đã có tài khoản Muse? Buff Token tại đây</span>
              </span>
              <ArrowRight className="size-3.5 text-white/60 shrink-0" />
            </Link>
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#111c1e]/70 p-4 text-xs text-white/55 flex items-start gap-2.5">
          <Info className="size-4 text-white/40 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Trang Tạo Acc Muse hiện hỗ trợ tạo thủ công qua Zalo Admin (không đặt đơn tự động qua API), giúp kiểm tra Gmail và xác nhận mã OTP nhanh chóng, chính xác hơn.
          </p>
        </div>
      </div>
    </div>
  )
}
