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

export function MuseVipAdminClient({
  initialConfig,
}: {
  initialConfig: MuseVipAdminConfig
}) {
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
          productName: productName.trim(),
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

      toast({
        title: "Đã lưu cấu hình Muse VIP",
        description: "Trang /muse-vip đã cập nhật giá và sẵn sàng nhận đơn VietQR.",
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
    <div className="space-y-6 max-w-5xl">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/60 pb-5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-heading text-xl sm:text-2xl font-bold text-foreground flex items-center gap-2">
              <Sparkles className="size-5 text-primary" />
              <span>Muse VIP (API Riêng AccGiaRe)</span>
            </h1>
            <span
              className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                existsInDb && isEnabled
                  ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                  : "bg-amber-500/10 text-amber-300 border-amber-500/30"
              }`}
            >
              {!existsInDb
                ? "Chưa khởi tạo DB"
                : isEnabled
                ? "Đang bật bán (/muse-vip)"
                : "Đang tạm tắt"}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Quản lý riêng 3 gói Muse AI từ nguồn <code className="text-foreground">accgiare.id.vn</code>. Hoàn toàn tách biệt, không hiển thị lên trang chủ hay danh mục chính.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link
            href="/muse-vip"
            target="_blank"
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-border bg-card hover:bg-secondary text-xs font-medium text-foreground transition-colors"
          >
            <span>Mở trang khách /muse-vip</span>
            <ExternalLink className="size-3.5" />
          </Link>
          <Button onClick={handleSave} disabled={saving} className="gap-1.5 h-9">
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
            <span>Lưu cấu hình</span>
          </Button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive flex items-start gap-2.5">
          <AlertCircle className="size-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Card 1: API Connection & Wallet Test */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-foreground flex items-center gap-2">
              <KeyRound className="size-4 text-primary" />
              <span>1. Kết nối Affiliate API (accgiare.id.vn)</span>
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              API Key được mã hóa AES-256-GCM trong Database, không lưu lộ ra mã nguồn.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={testing}
              onClick={() => handleTestApi(false)}
              className="gap-1.5 text-xs"
            >
              {testing ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <PlugZap className="size-3.5 text-emerald-400" />
              )}
              <span>Test API & Kiểm tra ví (0đ)</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={testing}
              onClick={() => handleTestApi(true)}
              className="gap-1.5 text-xs"
              title="Đồng bộ cả giá sỉ và lấy giá lẻ nguồn gợi ý"
            >
              <RefreshCw className="size-3.5" />
              <span>Lấy giá lẻ gợi ý</span>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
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

          <div className="space-y-1.5">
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
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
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
                  Key đã lưu an toàn. Số dư ghi nhận gần nhất:{" "}
                  <strong className="text-emerald-200">{formatPrice(balanceVnd)}</strong>
                </span>
              )}
            </div>
            {syncedPreviews && (
              <span className="text-[11px] text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="size-3.5" />
                <span>
                  Tìm thấy {syncedPreviews.filter((s) => s.found).length}/3 gói trên nguồn
                </span>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Card 2: Storefront Toggle & Custom Prices */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/60 pb-4">
          <div className="space-y-1 flex-1">
            <label className="text-xs font-medium text-muted-foreground block">
              Tiêu đề hiển thị trên trang /muse-vip
            </label>
            <Input
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              placeholder="Muse AI VIP — Kênh Chính Chủ & Token"
              className="max-w-md font-semibold"
            />
          </div>

          <button
            type="button"
            onClick={() => setIsEnabled((v) => !v)}
            className={`inline-flex items-center gap-2 h-10 px-4 rounded-xl border text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
              isEnabled
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-border bg-secondary text-muted-foreground"
            }`}
          >
            <Power className="size-3.5" />
            <span>{isEnabled ? "Đang mở bán /muse-vip" : "Đang tạm khóa bán"}</span>
          </button>
        </div>

        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm sm:text-base font-bold text-foreground">
              2. Tùy chỉnh giá bán từng gói (VNĐ)
            </h2>
            <span className="text-[11px] text-muted-foreground">
              Tự chỉnh giá bán để tính lợi nhuận so với giá sỉ
            </span>
          </div>

          <div className="space-y-3.5">
            {packages.map((pkg) => {
              const profit = pkg.priceCents - pkg.wholesaleVnd
              const remoteStatus = syncedPreviews?.find((s) => s.key === pkg.key)

              return (
                <div
                  key={pkg.key}
                  className={`rounded-xl border p-4 space-y-3 transition-colors ${
                    pkg.isActive
                      ? "border-border bg-background/50"
                      : "border-border/50 bg-background/20 opacity-70"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                          pkg.deliveryMode === "serials"
                            ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                            : "bg-sky-500/10 text-sky-300 border-sky-500/30"
                        }`}
                      >
                        {pkg.deliveryMode === "serials" ? "Serials Auto" : "Service OTP Gmail"}
                      </span>
                      <code className="text-[11px] text-muted-foreground bg-secondary px-1.5 py-0.5 rounded">
                        {pkg.externalVariantId}
                      </code>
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
                            : "• Đang tắt trên nguồn"}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3 text-xs">
                      <span className="text-muted-foreground">
                        Giá sỉ: <strong className="text-foreground">{formatPrice(pkg.wholesaleVnd)}</strong>
                      </span>
                      <span
                        className={`font-semibold ${
                          profit > 0
                            ? "text-emerald-400"
                            : profit === 0
                            ? "text-amber-300"
                            : "text-destructive"
                        }`}
                      >
                        Lời: {profit >= 0 ? "+" : ""}
                        {formatPrice(profit)}
                      </span>
                      <button
                        type="button"
                        onClick={() => updatePackageField(pkg.key, { isActive: !pkg.isActive })}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                          pkg.isActive
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                            : "border-border bg-secondary text-muted-foreground"
                        }`}
                      >
                        {pkg.isActive ? "Đang bật" : "Đã ẩn"}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-5 space-y-1">
                      <label className="text-[11px] text-muted-foreground block">
                        Tên gói hiển thị cho khách
                      </label>
                      <Input
                        value={pkg.name}
                        onChange={(e) => updatePackageField(pkg.key, { name: e.target.value })}
                        className="h-9 text-xs font-medium"
                      />
                    </div>

                    <div className="sm:col-span-3 space-y-1">
                      <label className="text-[11px] text-muted-foreground block">
                        Giá bán CAPYGO (đ) *
                      </label>
                      <Input
                        type="number"
                        min={1000}
                        step={500}
                        value={pkg.priceCents}
                        onChange={(e) =>
                          updatePackageField(pkg.key, {
                            priceCents: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="h-9 text-xs font-bold text-primary tabular-nums"
                      />
                    </div>

                    <div className="sm:col-span-2 space-y-1">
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

                    <div className="sm:col-span-2 space-y-1">
                      <label className="text-[11px] text-muted-foreground block">
                        Tối đa SL/đơn
                      </label>
                      <Input
                        type="number"
                        min={1}
                        max={pkg.deliveryMode === "service" ? 1 : 100}
                        disabled={pkg.deliveryMode === "service"}
                        value={pkg.deliveryMode === "service" ? 1 : pkg.maxQuantity ?? 20}
                        onChange={(e) =>
                          updatePackageField(pkg.key, {
                            maxQuantity: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                        className="h-9 text-xs tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
