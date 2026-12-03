import { Metadata } from "next"
import Link from "next/link"
import { getSiteSettings } from "@/lib/settings"
import { findTargetBuffMuseProduct } from "@/lib/buff-config"
import { getMuseVipStorefrontConfig } from "@/lib/muse-vip-config"
import { Header } from "@/components/storefront/Header"
import { Footer } from "@/components/storefront/Footer"
import { ZaloWidget } from "@/components/storefront/ZaloWidget"
import { BuffMuseClient, type BuffMuseVariant } from "@/components/storefront/BuffMuseClient"
import { ArrowLeft, Sparkles, Zap } from "lucide-react"

export const dynamic = "force-dynamic"
export const revalidate = 0

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  const siteName = settings?.siteName || "CAPYGO"
  return {
    title: `Buff Token Muse AI | ${siteName}`,
    description: `Nhập mã mời Muse AI, chọn số lượng Token (5B - 10B - 31B hoặc tùy chọn) và thanh toán nhanh qua VietQR tại ${siteName}.`,
  }
}

export default async function BuffMusePage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>
}) {
  const [settings, activeProduct, museVipConfig, resolvedSearchParams] = await Promise.all([
    getSiteSettings(),
    findTargetBuffMuseProduct(),
    getMuseVipStorefrontConfig(),
    searchParams,
  ])
  const initialInviteCode = (resolvedSearchParams?.code || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase()
    .slice(0, 12)

  const variants: BuffMuseVariant[] = (activeProduct?.variants || [])
    .filter((v) => v.isActive)
    .map((v) => {
      const parsedB =
        v.tokenAmountB ??
        (() => {
          const m = v.name.match(/(\d+)\s*b\b/i)
          return m ? parseInt(m[1], 10) : 1
        })()
      return {
        id: v.id,
        name: v.name,
        priceCents: v.priceCents,
        compareAtPriceCents: v.compareAtPriceCents,
        tokenAmountB: parsedB,
      }
    })
    .filter((v) => v.tokenAmountB > 0 && v.tokenAmountB <= 31)
    .sort((a, b) => a.tokenAmountB - b.tokenAmountB)

  const isOutOfStock = Boolean(
    !activeProduct ||
      activeProduct.visibility !== "public" ||
      activeProduct.editorialStatus !== "published" ||
      activeProduct.statusOverride === "out_of_stock" ||
      variants.length === 0
  )

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header initialSettings={settings} />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 sm:px-6 pt-4 pb-12 sm:py-8 space-y-5 sm:space-y-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="size-3.5" />
            <span>Trang chủ</span>
          </Link>

          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#24353D] bg-[#111B20] p-1">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#EAB067] text-[#0E161B] px-3.5 py-1.5 text-xs font-bold">
              <Zap className="size-3.5" />
              <span>Buff Token (Acc sẵn có)</span>
            </span>
            <Link
              href="/muse-vip"
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white/70 hover:text-white hover:bg-white/[0.06] transition-colors"
            >
              <Sparkles className="size-3.5 text-primary" />
              <span>Tạo Acc Chính Chủ</span>
              {!museVipConfig.isEnabled && (
                <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[10px] font-medium">
                  Tạm khóa
                </span>
              )}
            </Link>
          </div>
        </div>

        <BuffMuseClient
          productId={activeProduct?.id || null}
          productName={activeProduct?.name || "Buff Token Muse AI Chính Chủ"}
          isProductOutOfStock={isOutOfStock}
          variants={variants}
          initialInviteCode={initialInviteCode}
        />
      </main>

      <Footer initialSettings={settings} />
      <ZaloWidget />
    </div>
  )
}
