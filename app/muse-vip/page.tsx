import { Metadata } from "next"
import Link from "next/link"
import { ensureDatabaseSchema } from "@/lib/db"
import { getSiteSettings } from "@/lib/settings"
import { getMuseVipStorefrontConfig } from "@/lib/muse-vip-config"
import { Header } from "@/components/storefront/Header"
import { Footer } from "@/components/storefront/Footer"
import { ZaloWidget } from "@/components/storefront/ZaloWidget"
import { MuseVipClient } from "@/components/storefront/MuseVipClient"
import { ArrowLeft, Sparkles } from "lucide-react"

export const dynamic = "force-dynamic"
export const revalidate = 0

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  const siteName = settings?.siteName || "CAPYGO"
  return {
    title: `Muse AI VIP — Tài khoản & Token | ${siteName}`,
    description:
      "Mua nhanh Muse AI 1 Tỷ Token hoặc tạo tài khoản Muse AI chính chủ qua Gmail với thanh toán VietQR tự động.",
    robots: {
      index: false,
      follow: false,
    },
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

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 sm:px-6 pt-4 pb-12 sm:py-8 space-y-5">
        <div className="space-y-1.5">
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="size-3 sm:size-3.5" />
            <span>Trang chủ</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-heading font-bold text-xl sm:text-3xl tracking-tight text-foreground">
              {config.productName}
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 border border-primary/30 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
              <Sparkles className="size-3" />
              <span>Kênh bán riêng</span>
            </span>
          </div>

          <p className="text-xs sm:text-sm text-muted-foreground">
            Chọn gói Muse AI 1 Tỷ Token hoặc Tạo tài khoản Muse chính chủ qua Gmail, thanh toán nhanh bằng VietQR.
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
