import { prisma } from "@/lib/db"
import { getPublicPaymentAdminConfig } from "@/lib/payment-config"
import { SettingsClient } from "./SettingsClient"
import { PaymentSettingsSection } from "@/components/admin/PaymentSettingsSection"

export const dynamic = "force-dynamic"

export default async function AdminSettingsPage() {
  const [settings, paymentConfig] = await Promise.all([
    prisma.siteSettings.findUnique({
      where: { shopId: "main" },
    }),
    getPublicPaymentAdminConfig(),
  ])

  const fallbackName = process.env.NEXT_PUBLIC_STORE_NAME || "ACCGIARE"

  const initialData = {
    siteName: settings?.siteName || fallbackName,
    siteTitle: settings?.siteTitle || null,
    logoUrl: settings?.logoUrl || null,
    heroTitle: settings?.heroTitle || null,
    heroSubtitle: settings?.heroSubtitle || null,
    heroTitleColor: settings?.heroTitleColor || "#FAF4ED",
    heroHighlightColor: settings?.heroHighlightColor || "#E6A66F",
    heroCtaText: settings?.heroCtaText || "Khám phá các gói",
    showVisitorStats: typeof settings?.showVisitorStats === "boolean" ? settings.showVisitorStats : true,
    version: settings?.version || 1,
    updatedAt: settings?.updatedAt ? settings.updatedAt.toISOString() : null,
  }

  return (
    <div className="space-y-6">
      <PaymentSettingsSection initialConfig={paymentConfig} />
      <SettingsClient initialData={initialData} />
    </div>
  )
}
