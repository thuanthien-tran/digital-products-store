"use client"

import { useState } from "react"
import {
  Landmark,
  Mail,
  ShieldCheck,
  Loader2,
  Save,
  PlugZap,
  CheckCircle2,
  AlertCircle,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useToast } from "@/hooks/use-toast"
import { formatPrice } from "@/lib/utils"
import type { PublicPaymentAdminConfig } from "@/lib/payment-config"

interface PreviewTx {
  id: string
  amountIn: number
  description: string
  transactionDate?: string
  fromAddress: string
}

export function PaymentSettingsSection({
  initialConfig,
}: {
  initialConfig: PublicPaymentAdminConfig
}) {
  const { toast } = useToast()

  const [activeProvider, setActiveProvider] = useState(initialConfig.activeProvider)
  const [bankCode, setBankCode] = useState(initialConfig.bankCode)
  const [accountNumber, setAccountNumber] = useState(initialConfig.accountNumber)
  const [accountName, setAccountName] = useState(initialConfig.accountName)
  const [timoGmail, setTimoGmail] = useState(initialConfig.timoGmail)
  const [timoAppPassword, setTimoAppPassword] = useState("")
  const [hasPassword, setHasPassword] = useState(initialConfig.hasTimoAppPassword)
  const [passwordMasked, setPasswordMasked] = useState(initialConfig.timoAppPasswordMasked)
  const [timoSenderDomains, setTimoSenderDomains] = useState(initialConfig.timoSenderDomains)
  const [requireAuthPass, setRequireAuthPass] = useState(initialConfig.requireAuthPass)

  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [testResult, setTestResult] = useState<{
    foundCount: number
    transactions: PreviewTx[]
  } | null>(null)

  const handleSelectProvider = (next: "sepay" | "timo_email") => {
    setActiveProvider(next)
    setErrorMsg(null)
    if (next === "timo_email") {
      if (bankCode === "MB" || !bankCode) setBankCode("TIMO")
      if (!accountNumber || accountNumber === "0356970964") {
        setAccountNumber("9021885369698")
      }
      if (!accountName) setAccountName("TRAN THUAN THIEN")
    } else if (next === "sepay" && bankCode === "TIMO") {
      setBankCode("MB")
    }
  }

  const handleTestMail = async () => {
    setTesting(true)
    setErrorMsg(null)
    try {
      const res = await fetch("/api/admin/payment-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          timoGmail: timoGmail.trim(),
          timoAppPassword: timoAppPassword.trim() || undefined,
          timoSenderDomains: timoSenderDomains.trim(),
          requireAuthPass,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = data.error || "Test đọc Gmail thất bại"
        setErrorMsg(msg)
        toast({ title: "Lỗi đọc Mail Timo", description: msg, variant: "destructive" })
        return
      }

      setTestResult({
        foundCount: Number(data.foundCount || 0),
        transactions: Array.isArray(data.transactions) ? data.transactions : [],
      })
      toast({
        title: "Kết nối Gmail Timo thành công!",
        description: `Đọc được ${data.foundCount || 0} email biến động tăng từ Timo trong 48h qua.`,
      })
    } catch {
      toast({
        title: "Lỗi kết nối",
        description: "Không thể test đọc Gmail ngay lúc này.",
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
      const res = await fetch("/api/admin/payment-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activeProvider,
          bankCode: bankCode.trim(),
          accountNumber: accountNumber.trim(),
          accountName: accountName.trim(),
          timoGmail: timoGmail.trim(),
          timoAppPassword: timoAppPassword.trim() || undefined,
          timoSenderDomains: timoSenderDomains.trim(),
          requireAuthPass,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = data.error || "Không thể lưu cấu hình thanh toán"
        setErrorMsg(msg)
        toast({ title: "Lưu thất bại", description: msg, variant: "destructive" })
        return
      }

      const cfg: PublicPaymentAdminConfig = data.config
      setActiveProvider(cfg.activeProvider)
      setBankCode(cfg.bankCode)
      setAccountNumber(cfg.accountNumber)
      setAccountName(cfg.accountName)
      setTimoGmail(cfg.timoGmail)
      setHasPassword(cfg.hasTimoAppPassword)
      setPasswordMasked(cfg.timoAppPasswordMasked)
      setTimoAppPassword("")
      setRequireAuthPass(cfg.requireAuthPass)

      toast({
        title: "Đã lưu cấu hình Ngân hàng & Đối soát",
        description:
          cfg.activeProvider === "timo_email"
            ? `Đang dùng Timo Email (${cfg.bankCode} - ${cfg.accountNumber}) để tạo QR & tự chốt đơn.`
            : `Đang dùng SePay (${cfg.bankCode} - ${cfg.accountNumber}).`,
      })
    } catch {
      toast({
        title: "Lỗi kết nối",
        description: "Không thể lưu cấu hình thanh toán.",
        variant: "destructive",
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-card p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/60 pb-4">
        <div className="space-y-1">
          <h2 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
            <Landmark className="size-5 text-primary" />
            <span>Ngân hàng VietQR &amp; Đối soát tự động (Timo Email / SePay)</span>
          </h2>
          <p className="text-xs text-muted-foreground">
            Khi chọn <strong>Timo Email (IMAP)</strong>, web tạo QR chuẩn Napas247 về tài khoản Timo của bạn và tự đọc mail Timo để duyệt đơn + chạy Buff/Tạo TK ngay.
          </p>
        </div>

        <Button onClick={handleSave} disabled={saving} className="gap-1.5 h-9 shrink-0 cursor-pointer">
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          <span>Lưu thanh toán</span>
        </Button>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
          <AlertCircle className="size-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Switcher */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => handleSelectProvider("timo_email")}
          className={`text-left rounded-xl border p-4 transition-all cursor-pointer ${
            activeProvider === "timo_email"
              ? "border-primary bg-primary/10"
              : "border-border bg-background/50 hover:bg-secondary/30"
          }`}
        >
          <div className="flex items-center justify-between font-bold text-xs sm:text-sm text-foreground">
            <span className="flex items-center gap-2">
              <Mail className="size-4 text-primary" />
              <span>Timo Email (IMAP Gmail)</span>
            </span>
            {activeProvider === "timo_email" && (
              <span className="text-[10px] font-bold text-primary uppercase">Đang chọn</span>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground mt-1.5 leading-relaxed">
            Không cần SePay. Khách quét QR về Timo (ghi đúng mã đơn <code className="font-mono">AG...</code>), hệ thống tự đọc mail Timo kiểm tra SPF/DKIM và tự động kích hoạt đơn.
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleSelectProvider("sepay")}
          className={`text-left rounded-xl border p-4 transition-all cursor-pointer ${
            activeProvider === "sepay"
              ? "border-primary bg-primary/10"
              : "border-border bg-background/50 hover:bg-secondary/30"
          }`}
        >
          <div className="flex items-center justify-between font-bold text-xs sm:text-sm text-foreground">
            <span className="flex items-center gap-2">
              <Landmark className="size-4 text-muted-foreground" />
              <span>SePay (MBBank / API &amp; Webhook)</span>
            </span>
            {activeProvider === "sepay" && (
              <span className="text-[10px] font-bold text-primary uppercase">Đang chọn</span>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground mt-1.5 leading-relaxed">
            Dùng lại luồng đối soát SePay Webhook &amp; SePay API mặc định trước đó.
          </p>
        </button>
      </div>

      {/* Bank Info */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="space-y-1">
          <label className="text-xs font-medium text-foreground block">Mã ngân hàng *</label>
          <Input
            value={bankCode}
            onChange={(e) => setBankCode(e.target.value.toUpperCase())}
            placeholder="TIMO hoặc MB"
            className="font-mono text-xs uppercase"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-foreground block">Số tài khoản nhận tiền *</label>
          <Input
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value)}
            placeholder="VD: 9021123456789"
            className="font-mono text-xs"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-foreground block">Tên chủ tài khoản *</label>
          <Input
            value={accountName}
            onChange={(e) => setAccountName(e.target.value.toUpperCase())}
            placeholder="TRAN THUAN THIEN"
            className="font-mono text-xs uppercase"
          />
        </div>
      </div>

      {/* Timo IMAP Config */}
      <div className="rounded-xl border border-border/80 bg-background/40 p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-foreground flex items-center gap-2">
              <Mail className="size-4 text-primary" />
              <span>Cấu hình Gmail nhận biến động số dư Timo</span>
            </h3>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Bật Xác minh 2 bước trong Google Account → tạo <strong>Mật khẩu ứng dụng (16 ký tự)</strong> dán vào đây (mã hóa AES-256-GCM trong DB).
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={testing}
            onClick={handleTestMail}
            className="gap-1.5 text-xs cursor-pointer"
          >
            {testing ? <Loader2 className="size-3.5 animate-spin" /> : <PlugZap className="size-3.5 text-emerald-400" />}
            <span>Test đọc Email Timo (0đ)</span>
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <div className="space-y-1">
            <label className="text-xs font-medium text-foreground block">Gmail nhận thông báo</label>
            <Input
              type="email"
              value={timoGmail}
              onChange={(e) => setTimoGmail(e.target.value)}
              placeholder="emailnhan@gmail.com"
              className="font-mono text-xs"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-foreground block">
              App Password Gmail {hasPassword && passwordMasked ? `(Đã lưu: ${passwordMasked})` : ""}
            </label>
            <Input
              type="password"
              value={timoAppPassword}
              onChange={(e) => setTimoAppPassword(e.target.value)}
              placeholder={hasPassword ? "Để trống nếu giữ nguyên..." : "xxxx xxxx xxxx xxxx"}
              className="font-mono text-xs"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-foreground block">Domain người gửi tin cậy</label>
            <Input
              value={timoSenderDomains}
              onChange={(e) => setTimoSenderDomains(e.target.value)}
              placeholder="timo.vn"
              className="font-mono text-xs"
            />
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
          <input
            type="checkbox"
            checked={requireAuthPass}
            onChange={(e) => setRequireAuthPass(e.target.checked)}
            className="size-4 rounded border-border accent-primary cursor-pointer"
          />
          <ShieldCheck className="size-4 text-emerald-400 shrink-0" />
          <span>
            Bắt buộc kiểm tra <code className="font-mono text-foreground">spf=pass &amp; dkim=pass</code> từ Gmail (khuyên bật để chống giả mạo email)
          </span>
        </label>

        {testResult && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2 text-xs">
            <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="size-4" />
              <span>Tìm thấy {testResult.foundCount} email tăng số dư Timo hợp lệ trong 48h gần nhất:</span>
            </div>
            {testResult.transactions.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">
                Kết nối Gmail thành công, nhưng hiện chưa có email thông báo &ldquo;vừa tăng ... VND&rdquo; nào trong 48h qua (hoặc header SPF/DKIM không khớp).
              </p>
            ) : (
              <div className="space-y-1.5">
                {testResult.transactions.map((tx) => (
                  <div
                    key={tx.id}
                    className="rounded-lg border border-border/60 bg-background/60 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="font-bold text-emerald-400">+{formatPrice(tx.amountIn)}</span>
                    <span className="font-mono text-foreground truncate max-w-md">{tx.description || "(Không có mô tả)"}</span>
                    <span className="text-muted-foreground">{tx.transactionDate || ""}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
