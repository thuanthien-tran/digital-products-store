"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useToast } from "@/hooks/use-toast"
import { Loader2, Save, ShieldAlert } from "lucide-react"

type MetaLinkedAction = "warn_stop" | "create_new" | "continue"

interface MuseRegPolicyState {
  metaLinkedWarningEnabled: boolean
  metaLinkedThreshold: number
  metaLinkedAction: MetaLinkedAction
  metaLinkedWarningText: string
  blockDisposableEmail: boolean
}

const DEFAULT_STATE: MuseRegPolicyState = {
  metaLinkedWarningEnabled: true,
  metaLinkedThreshold: 1,
  metaLinkedAction: "warn_stop",
  metaLinkedWarningText:
    "Phát hiện Gmail này đang liên kết với {count} tài khoản Meta (Facebook/Instagram/Threads...). Vui lòng dùng Gmail trắng thông tin chưa liên kết để tránh rủi ro bị khóa tài khoản!",
  blockDisposableEmail: true,
}

export function MuseGuardPolicyCard() {
  const { toast } = useToast()
  const [policy, setPolicy] = useState<MuseRegPolicyState>(DEFAULT_STATE)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let mounted = true
    fetch("/api/admin/muse-policy", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (!mounted || !data?.success || !data.policy) return
        setPolicy({ ...DEFAULT_STATE, ...data.policy })
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [])

  const handleSave = async () => {
    setSaving(true)
    try {
      const res = await fetch("/api/admin/muse-policy", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(policy),
      })
      const data = await res.json()
      if (!res.ok || !data?.success) {
        toast({
          variant: "destructive",
          title: "Không thể lưu cấu hình",
          description: data?.error || "Đã có lỗi xảy ra.",
        })
        return
      }
      setPolicy({ ...DEFAULT_STATE, ...data.policy })
      toast({
        title: "Đã lưu cấu hình cảnh báo",
        description: "Worker và trang đặt hàng sẽ áp dụng quy tắc mới ngay lập tức.",
      })
    } catch {
      toast({
        variant: "destructive",
        title: "Lỗi kết nối",
        description: "Không thể lưu cấu hình bảo vệ tạo acc Muse.",
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="rounded-xl border border-border/60 bg-card/80 p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-bold flex items-center gap-2 text-foreground">
            <ShieldAlert className="h-5 w-5 text-amber-400 shrink-0" />
            <span>Cấu Hình Kiểm Tra Email &amp; Cảnh Báo Liên Kết Meta</span>
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Tự động chặn email sai/mail rác trước khi gọi Worker và cảnh báo khi Gmail đã liên kết nhiều tài khoản Meta (Facebook, Instagram, Threads...).
          </p>
        </div>

        <Button
          type="button"
          onClick={handleSave}
          disabled={loading || saving}
          size="sm"
          className="gap-1.5 shrink-0"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          <span>Lưu quy tắc</span>
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground py-3">
          <Loader2 className="h-4 w-4 animate-spin" />
          Đang tải cấu hình...
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-1">
          <div className="md:col-span-6 space-y-2.5">
            <label className="flex items-start gap-2.5 p-3 rounded-lg border border-border/70 bg-background/50 cursor-pointer">
              <input
                type="checkbox"
                checked={policy.metaLinkedWarningEnabled}
                onChange={(e) =>
                  setPolicy((p) => ({ ...p, metaLinkedWarningEnabled: e.target.checked }))
                }
                className="mt-0.5 size-4 rounded border-border accent-amber-500"
              />
              <div>
                <div className="text-xs font-semibold text-foreground">
                  Bật kiểm tra Gmail liên kết tài khoản Meta
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Khi Muse hiện màn &ldquo;Continue with your Meta Account / X profiles will have access&rdquo;, hệ thống sẽ xử lý theo quy tắc bên dưới.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-lg border border-border/70 bg-background/50 cursor-pointer">
              <input
                type="checkbox"
                checked={policy.blockDisposableEmail}
                onChange={(e) =>
                  setPolicy((p) => ({ ...p, blockDisposableEmail: e.target.checked }))
                }
                className="mt-0.5 size-4 rounded border-border accent-amber-500"
              />
              <div>
                <div className="text-xs font-semibold text-foreground">
                  Chặn email tạm thời / mail rác (tempmail, 10minutemail...)
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Báo lỗi ngay trên web (đồng thời bắt lỗi gõ nhầm như gmai.com, gmail.con).
                </div>
              </div>
            </label>
          </div>

          <div className="md:col-span-6 grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-5">
              <label className="block text-xs font-medium text-muted-foreground mb-1">
                Ngưỡng số profile liên kết
              </label>
              <Input
                type="number"
                min={1}
                max={20}
                value={policy.metaLinkedThreshold}
                onChange={(e) =>
                  setPolicy((p) => ({
                    ...p,
                    metaLinkedThreshold: Math.max(1, Math.min(20, Number(e.target.value) || 1)),
                  }))
                }
                className="h-9 text-xs"
              />
              <p className="text-[10.5px] text-muted-foreground mt-1">
                VD: 1 = chặn mọi mail đã dính Meta; 2 = cảnh báo khi có từ 2 profile trở lên.
              </p>
            </div>

            <div className="sm:col-span-7">
              <label className="block text-xs font-medium text-muted-foreground mb-1">
                Hành động khi phát hiện vượt ngưỡng
              </label>
              <select
                value={policy.metaLinkedAction}
                onChange={(e) =>
                  setPolicy((p) => ({
                    ...p,
                    metaLinkedAction: e.target.value as MetaLinkedAction,
                  }))
                }
                className="w-full h-9 px-2.5 rounded-md border border-border bg-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="warn_stop">Dừng &amp; bật Popup cảnh báo (Khuyên dùng)</option>
                <option value="create_new">Tự động bấm &quot;Create new account&quot;</option>
                <option value="continue">Vẫn bấm &quot;Continue&quot; (Như cũ)</option>
              </select>
            </div>

            <div className="sm:col-span-12">
              <label className="block text-xs font-medium text-muted-foreground mb-1">
                Nội dung Popup cảnh báo (dùng <code className="text-amber-300">{"{count}"}</code> để chèn số profile)
              </label>
              <textarea
                rows={2}
                value={policy.metaLinkedWarningText}
                onChange={(e) =>
                  setPolicy((p) => ({ ...p, metaLinkedWarningText: e.target.value }))
                }
                className="w-full p-2.5 rounded-md border border-border bg-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary resize-y"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
