import Link from "next/link"
import { ExternalLink, Sparkles } from "lucide-react"
import { ensureDatabaseSchema } from "@/lib/db"
import { getMuseVipAdminConfig } from "@/lib/muse-vip-config"
import { getMuseWorkerStatus } from "@/lib/muse-reg-job"
import { MuseVipApiSection } from "@/components/admin/MuseVipSection"
import { MuseGuardPolicyCard } from "@/components/admin/MuseGuardPolicyCard"
import { MuseInviteLookupCard } from "@/components/admin/MuseInviteLookupCard"

export const dynamic = "force-dynamic"
export const revalidate = 0

export default async function AdminMuseVipPage() {
  await ensureDatabaseSchema()
  const [museVipConfig, workerStatus] = await Promise.all([
    getMuseVipAdminConfig(),
    getMuseWorkerStatus(),
  ])

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-heading font-bold text-xl sm:text-2xl text-foreground flex items-center gap-2">
            <Sparkles className="size-5 text-primary" />
            <span>Tạo Tài Khoản Muse Chính Chủ</span>
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Quản lý riêng các gói Tạo Acc Muse trên Gmail khách hàng và kho cấu hình VPN WireGuard Canada.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border text-xs font-semibold ${
              workerStatus.online
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-amber-500/30 bg-amber-500/10 text-amber-300"
            }`}
          >
            <span
              className={`size-2 rounded-full ${
                workerStatus.online ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
              }`}
            />
            <span>
              {workerStatus.online
                ? `Worker Online (${workerStatus.vpnCountry || "CA"})`
                : "Worker Offline"}
            </span>
          </span>

          <Link
            href="/muse-vip"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-border bg-card hover:bg-secondary text-xs font-semibold text-foreground transition-btn"
          >
            <span>Mở /muse-vip</span>
            <ExternalLink className="size-3.5 text-primary" />
          </Link>
        </div>
      </div>

      <MuseVipApiSection initialConfig={museVipConfig} mode="reg_only" />
      <MuseGuardPolicyCard />
      <MuseInviteLookupCard />
    </div>
  )
}
