import { Metadata } from "next"
import Link from "next/link"
import { ensureDatabaseSchema } from "@/lib/db"
import { getSiteSettings } from "@/lib/settings"
import { getMuseVipStorefrontConfig } from "@/lib/muse-vip-config"
import { Header } from "@/components/storefront/Header"
import { Footer } from "@/components/storefront/Footer"
import { ZaloWidget } from "@/components/storefront/ZaloWidget"
import { MuseVipClient } from "@/components/storefront/MuseVipClient"
import { ArrowLeft, Sparkles, Zap } from "lucide-react"

export const dynamic = "force-dynamic"
export const revalidate = 0

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  const siteName = settings?.siteName || "CAPYGO"
  return {
    title: `Tạo Tài Khoản Muse AI Chính Chủ | ${siteName}`,
    description:
      "Hướng dẫn tạo tài khoản Muse AI chính chủ (Muse Trắng hoặc kèm Buff 30B) trên Gmail của bạn, hỗ trợ tạo trực tiếp qua Zalo.",
  }
}

export default async function MuseVipPage() {
  await ensureDatabaseSchema()
  const [settings, config] = await Promise.all([
    getSiteSettings(),
    getMuseVipStorefrontConfig(),
  ])

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header initialSettings={settings} />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 sm:px-6 pt-4 pb-12 sm:py-8 space-y-5 sm:space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="size-3.5" />
            <span>Trang chủ</span>
          </Link>

          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#24353D] bg-[#111B20] p-1">
            <Link
              href="/buff-muse"
              className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-[#9BAAB2] hover:text-white hover:bg-[#18252B] transition-colors"
            >
              <Zap className="size-3.5 text-[#EAB067]" />
              <span>Buff Token (Acc sẵn có)</span>
            </Link>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#EAB067] text-[#0E161B] px-3.5 py-1.5 text-xs font-bold">
              <Sparkles className="size-3.5" />
              <span>Tạo Acc Chính Chủ</span>
            </span>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-heading font-bold text-xl sm:text-3xl tracking-tight text-white">
              {config.productName}
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.05] border border-white/12 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
              <Sparkles className="size-3" />
              <span>Gmail Chính Chủ · Hỗ trợ qua Zalo</span>
            </span>
          </div>

          <p className="text-xs sm:text-sm text-white/65">
            Xem bảng gói Tạo tài khoản Muse chính chủ (Muse Trắng hoặc kèm sẵn Buff 30B) và hướng dẫn chi tiết, sau đó nhắn Zalo Admin để được tạo trực tiếp trên Gmail của bạn.
          </p>
        </div>

        <MuseVipClient
          isEnabled={config.isEnabled}
          productName={config.productName}
          packages={config.packages}
        />
      </main>

      <Footer initialSettings={settings} />
      <ZaloWidget />
    </div>
  )
}
