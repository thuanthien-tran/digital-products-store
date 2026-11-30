"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  Sparkles,
  Save,
  Loader2,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  PlugZap,
  Power,
  KeyRound,
  Wallet,
  RefreshCw,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useToast } from "@/hooks/use-toast"
import { formatPrice } from "@/lib/utils"
import type { MuseVipAdminConfig, MuseVipPackageConfig } from "@/lib/muse-vip-config"

interface WalletPreview {
  name: string
  code: string
  tier?: string
  availableBalanceVnd: number
  pendingBalanceVnd: number
}

interface SyncedPkgPreview {
  key: string
  found: boolean
  affiliateEnabled: boolean
  wholesaleVnd: number
  suggestedRetailVnd: number
}

interface MuseVipSectionProps {
  initialConfig: MuseVipAdminConfig
  onConnectionChanged?: (connected: boolean) => void
}

export function MuseVipApiSection({
  initialConfig,
  onConnectionChanged,
}: MuseVipSectionProps) {
  const router = useRouter()
  const { toast } = useToast()

  const [existsInDb, setExistsInDb] = useState(initialConfig.existsInDb)
  const [productName, setProductName] = useState(initialConfig.productName)
  const [isEnabled, setIsEnabled] = useState(initialConfig.isEnabled)
  const [packages, setPackages] = useState<MuseVipPackageConfig[]>(initialConfig.packages)

  const [baseUrl, setBaseUrl] = useState(initialConfig.connection.baseUrl)
  const [apiKeyInput, setApiKeyInput] = useState("")
  const [hasApiKey, setHasApiKey] = useState(initialConfig.connection.hasApiKey)
  const [apiKeyMasked, setApiKeyMasked] = useState(initialConfig.connection.apiKeyMasked)
  const [balanceVnd, setBalanceVnd] = useState(initialConfig.connection.balanceVnd)

  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [testWallet, setTestWallet] = useState<WalletPreview | null>(null)
  const [syncedPreviews, setSyncedPreviews] = useState<SyncedPkgPreview[] | null>(null)

  const updatePackageField = (
    key: string,
    patch: Partial<MuseVipPackageConfig>
  ) => {
    setPackages((prev) =>
      prev.map((p) => (p.key === key ? { ...p, ...patch } : p))
    )
  }

  const handleTestApi = async (applySuggestedPrices = false) => {
    setTesting(true)
    setErrorMsg(null)
    try {
      const res = await fetch("/api/admin/muse-vip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl: baseUrl.trim(),
          apiKey: apiKeyInput.trim() || undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = data.error || "Test API thất bại"
        setErrorMsg(msg)
        toast({ title: "Test API lỗi", description: msg, variant: "destructive" })
        return
      }

      setTestWallet(data.wallet)
      setBalanceVnd(data.wallet?.availableBalanceVnd ?? 0)
      if (Array.isArray(data.syncedPackages)) {
        setSyncedPreviews(data.syncedPackages)
        setPackages((prev) =>
          prev.map((pkg) => {
            const found = data.syncedPackages.find(
              (sp: SyncedPkgPreview) => sp.key === pkg.key
            )
            if (!found) return pkg
            return {
              ...pkg,
              wholesaleVnd: found.wholesaleVnd,
              ...(applySuggestedPrices
                ? { priceCents: Math.max(1000, found.suggestedRetailVnd) }
                : {}),
            }
          })
        )
      }

      toast({
        title: "Kết nối AccGiaRe API thành công (0đ)",
        description: `Ví CTV ${data.wallet?.code || ""}: ${formatPrice(
          data.wallet?.availableBalanceVnd ?? 0
        )} • Đã đồng bộ giá sỉ mới nhất.`,
      })
    } catch {
      toast({
        title: "Lỗi kết nối",
        description: "Không thể gọi kiểm tra API lúc này.",
        variant: "destructive",
      })
    } finally {
      setTesting(false)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    setErrorMsg(null)
    try {
      const res = await fetch("/api/admin/muse-vip", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productName: productName.trim() || "Tạo Tài Khoản Muse AI Chính Chủ",
          isEnabled,
          baseUrl: baseUrl.trim(),
          apiKey: apiKeyInput.trim() || undefined,
          packages: packages.map((p) => ({
            key: p.key,
            name: p.name.trim(),
            priceCents: Number(p.priceCents),
            compareAtPriceCents: p.compareAtPriceCents ? Number(p.compareAtPriceCents) : null,
            wholesaleVnd: Number(p.wholesaleVnd),
            maxQuantity: p.deliveryMode === "service" ? 1 : p.maxQuantity,
            isActive: p.isActive,
          })),
        }),
      })

      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = data.error || "Lưu cấu hình thất bại"
        setErrorMsg(msg)
        toast({ title: "Lưu thất bại", description: msg, variant: "destructive" })
        return
      }

      const cfg: MuseVipAdminConfig = data.config
      setExistsInDb(cfg.existsInDb)
      setProductName(cfg.productName)
      setIsEnabled(cfg.isEnabled)
      setPackages(cfg.packages)
      setHasApiKey(cfg.connection.hasApiKey)
      setApiKeyMasked(cfg.connection.apiKeyMasked)
      setApiKeyInput("")
      onConnectionChanged?.(Boolean(cfg.connection.hasApiKey && cfg.connection.isEnabled))

      toast({
        title: "Đã lưu API AccGiaRe & Gói Tài Khoản",
        description: "Cả Buff Auto (/buff-muse) và Tạo TK Chính Chủ (/muse-vip) đã dùng cấu hình mới.",
      })
      router.refresh()
    } catch {
      toast({
        title: "Lỗi kết nối",
        description: "Không thể lưu cấu hình lên máy chủ.",
        variant: "destructive",
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
          <AlertCircle className="size-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Card 1: Shared AccGiaRe Affiliate API Connection */}
      <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-foreground flex items-center gap-2">
              <KeyRound className="size-4 text-primary" />
              <span>1. Kết nối API AccGiaRe (Dùng chung cho Buff Auto &amp; Tạo TK)</span>
            </h2>
            <p className="text-[11px] sm:text-xs text-muted-foreground mt-0.5">
              Dán API Key 1 lần ở đây để chạy cả <strong>Auto-Buff Token</strong> và <strong>Tạo Tài Khoản Chính Chủ</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={testing}
              onClick={() => handleTestApi(false)}
              className="gap-1.5 text-xs cursor-pointer"
            >
              {testing ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <PlugZap className="size-3.5 text-emerald-400" />
              )}
              <span>Test API &amp; Ví (0đ)</span>
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving}
              onClick={handleSave}
              className="gap-1.5 text-xs bg-primary hover:bg-caramel-light text-primary-foreground cursor-pointer"
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
              <span>Lưu Key &amp; Gói Chính Chủ</span>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div className="space-y-1">
            <label className="text-xs font-medium text-foreground block">
              Secret API Key {hasApiKey && apiKeyMasked ? `(Đang lưu: ${apiKeyMasked})` : "*"}
            </label>
            <Input
              type="password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder={
                hasApiKey
                  ? "Để trống nếu giữ nguyên key hiện tại..."
                  : "Dán API Key dạng ctv_..."
              }
              className="font-mono text-xs"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-foreground block">API Base URL</label>
            <Input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://accgiare.id.vn/api/v1/affiliate"
              className="font-mono text-xs"
            />
          </div>
        </div>

        {(testWallet || hasApiKey) && (
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-emerald-300">
              <Wallet className="size-4 shrink-0" />
              {testWallet ? (
                <span>
                  Đã xác thực live: <strong>{testWallet.name}</strong> ({testWallet.code})
                  {testWallet.tier ? ` • ${testWallet.tier}` : ""} — Số dư ví:{" "}
                  <strong className="text-emerald-200">
                    {formatPrice(testWallet.availableBalanceVnd)}
                  </strong>
                </span>
              ) : (
                <span>
                  API Key đã lưu an toàn. Số dư gần nhất:{" "}
                  <strong className="text-emerald-200">{formatPrice(balanceVnd)}</strong>
                </span>
              )}
            </div>
            {syncedPreviews && (
              <span className="text-[11px] text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="size-3.5" />
                <span>
                  Tìm thấy {syncedPreviews.filter((s) => s.found).length}/{packages.length} gói tạo TK trên nguồn
                </span>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Card 2: Muse Chính Chủ Packages (/muse-vip) */}
      <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/60 pb-3.5">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-foreground flex items-center gap-2">
              <Sparkles className="size-4 text-primary" />
              <span>Gói Tạo Tài Khoản Muse Chính Chủ (/muse-vip)</span>
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                  existsInDb && isEnabled
                    ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                    : "bg-amber-500/10 text-amber-300 border-amber-500/30"
                }`}
              >
                {!existsInDb ? "Chưa lưu" : isEnabled ? "Đang bật" : "Đang tắt"}
              </span>
            </h2>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Ẩn khỏi trang chủ, mở riêng tại <code className="font-mono">/muse-vip</code> và tab chuyển nhanh trên <code className="font-mono">/buff-muse</code>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={testing}
              onClick={() => handleTestApi(true)}
              className="gap-1.5 text-xs cursor-pointer"
            >
              <RefreshCw className="size-3.5" />
              <span>Lấy giá gợi ý</span>
            </Button>
            <Link
              href="/muse-vip"
              target="_blank"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-background hover:bg-secondary text-xs font-medium text-foreground transition-colors"
            >
              <span>Mở /muse-vip</span>
              <ExternalLink className="size-3" />
            </Link>
            <button
              type="button"
              onClick={() => setIsEnabled((v) => !v)}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                isEnabled
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-border bg-secondary text-muted-foreground"
              }`}
            >
              <Power className="size-3.5" />
              <span>{isEnabled ? "Đang mở bán" : "Đang tắt"}</span>
            </button>
          </div>
        </div>

        <div className="space-y-1 max-w-md">
          <label className="text-[11px] font-medium text-muted-foreground block">
            Tiêu đề hiển thị trên /muse-vip
          </label>
          <Input
            value={productName}
            onChange={(e) => setProductName(e.target.value)}
            placeholder="Tạo Tài Khoản Muse AI Chính Chủ"
            className="h-9 text-xs font-semibold"
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {packages.map((pkg) => {
            const profit = pkg.priceCents - pkg.wholesaleVnd
            const remoteStatus = syncedPreviews?.find((s) => s.key === pkg.key)

            return (
              <div
                key={pkg.key}
                className={`rounded-xl border p-3.5 space-y-3 transition-colors ${
                  pkg.isActive
                    ? "border-border bg-background/50"
                    : "border-border/50 bg-background/20 opacity-70"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-sky-500/10 text-sky-300 border-sky-500/30">
                      Service OTP Gmail
                    </span>
                    {remoteStatus && (
                      <span
                        className={`text-[11px] font-medium ${
                          remoteStatus.found && remoteStatus.affiliateEnabled
                            ? "text-emerald-400"
                            : "text-destructive"
                        }`}
                      >
                        {remoteStatus.found && remoteStatus.affiliateEnabled
                          ? "• API nguồn OK"
                          : "• Đang tắt"}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5 text-xs">
                    <span className="text-muted-foreground">
                      Sỉ: <strong className="text-foreground">{formatPrice(pkg.wholesaleVnd)}</strong>
                    </span>
                    <span
                      className={`font-semibold ${
                        profit > 0 ? "text-emerald-400" : profit === 0 ? "text-amber-300" : "text-destructive"
                      }`}
                    >
                      Lời: {profit >= 0 ? "+" : ""}
                      {formatPrice(profit)}
                    </span>
                    <button
                      type="button"
                      onClick={() => updatePackageField(pkg.key, { isActive: !pkg.isActive })}
                      className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold cursor-pointer ${
                        pkg.isActive
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                          : "border-border bg-secondary text-muted-foreground"
                      }`}
                    >
                      {pkg.isActive ? "Bật" : "Ẩn"}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-muted-foreground block">Tên gói</label>
                  <Input
                    value={pkg.name}
                    onChange={(e) => updatePackageField(pkg.key, { name: e.target.value })}
                    className="h-9 text-xs font-medium"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] text-muted-foreground block">
                      Giá bán (VNĐ) *
                    </label>
                    <Input
                      type="number"
                      min={1000}
                      step={1000}
                      value={pkg.priceCents}
                      onChange={(e) =>
                        updatePackageField(pkg.key, {
                          priceCents: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="h-9 text-xs font-bold text-primary tabular-nums"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] text-muted-foreground block">
                      Giá gạch (tùy chọn)
                    </label>
                    <Input
                      type="number"
                      min={0}
                      step={1000}
                      value={pkg.compareAtPriceCents ?? ""}
                      onChange={(e) =>
                        updatePackageField(pkg.key, {
                          compareAtPriceCents:
                            e.target.value === "" ? null : Number(e.target.value) || null,
                        })
                      }
                      placeholder="Trống"
                      className="h-9 text-xs tabular-nums"
                    />
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        <div className="flex justify-end pt-1">
          <Button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="gap-1.5 h-9 px-4 text-xs font-semibold bg-primary hover:bg-caramel-light text-primary-foreground cursor-pointer"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            <span>Lưu API Key &amp; Gói Tạo Tài Khoản</span>
          </Button>
        </div>
      </div>
    </div>
  )
}
