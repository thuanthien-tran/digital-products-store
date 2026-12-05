"use client"

import { useState, useEffect, useCallback } from "react"
import {
  Megaphone,
  Plus,
  Edit3,
  Trash2,
  Power,
  RefreshCw,
  Clock,
  Eye,
  Sparkles,
  CheckCircle2,
  PauseCircle,
  CalendarClock,
  History,
  Send,
  X,
} from "lucide-react"
import {
  AnnouncementPopupCard,
  AnnouncementTopBarCard,
  PRESET_CONFIG,
} from "@/components/storefront/AnnouncementVisuals"
import type {
  AnnouncementDTO,
  AnnouncementDisplayType,
  AnnouncementFrequency,
  AnnouncementPreset,
  AnnouncementRuntimeStatus,
} from "@/lib/announcements"

interface FormState {
  id: string | null
  title: string
  content: string
  displayType: AnnouncementDisplayType
  preset: AnnouncementPreset
  badgeText: string
  ctaLabel: string
  ctaUrl: string
  couponCode: string
  frequency: AnnouncementFrequency
  priority: number
  isActive: boolean
  startAt: string
  endAt: string
  bumpVersion: boolean
}

const EMPTY_FORM: FormState = {
  id: null,
  title: "",
  content: "",
  displayType: "popup",
  preset: "hot",
  badgeText: "",
  ctaLabel: "",
  ctaUrl: "",
  couponCode: "",
  frequency: "once",
  priority: 10,
  isActive: true,
  startAt: "",
  endAt: "",
  bumpVersion: false,
}

function toDateTimeLocalValue(iso: string | null): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function fromDateTimeLocalValue(val: string): string | null {
  if (!val.trim()) return null
  const d = new Date(val)
  if (Number.isNaN(d.getTime())) return null
  return d.toISOString()
}

function formatViDateTime(iso: string | null): string {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

const STATUS_META: Record<
  AnnouncementRuntimeStatus,
  { label: string; className: string; icon: typeof CheckCircle2 }
> = {
  active: {
    label: "Đang chạy",
    className: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    icon: CheckCircle2,
  },
  scheduled: {
    label: "Đã lên lịch",
    className: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    icon: CalendarClock,
  },
  expired: {
    label: "Đã kết thúc",
    className: "bg-zinc-500/15 text-zinc-400 border-zinc-500/30",
    icon: History,
  },
  paused: {
    label: "Tạm dừng",
    className: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    icon: PauseCircle,
  },
}

const FREQUENCY_LABELS: Record<AnnouncementFrequency, string> = {
  once: "1 lần duy nhất",
  daily: "1 lần / 24h",
  always: "Luôn hiện",
}

export function AnnouncementsClient() {
  const [items, setItems] = useState<AnnouncementDTO[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [editorOpen, setEditorOpen] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)

  const loadAnnouncements = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/admin/announcements", { cache: "no-store" })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || "Không thể tải danh sách thông báo")
      setItems(Array.isArray(data.announcements) ? data.announcements : [])
    } catch (err: any) {
      setError(err?.message || "Lỗi tải dữ liệu")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadAnnouncements()
  }, [loadAnnouncements])

  const flashNotice = (msg: string) => {
    setNotice(msg)
    setTimeout(() => setNotice((prev) => (prev === msg ? null : prev)), 3500)
  }

  const openCreate = () => {
    setForm(EMPTY_FORM)
    setError(null)
    setEditorOpen(true)
  }

  const openEdit = (item: AnnouncementDTO) => {
    setForm({
      id: item.id,
      title: item.title,
      content: item.content,
      displayType: item.displayType,
      preset: item.preset,
      badgeText: item.badgeText || "",
      ctaLabel: item.ctaLabel || "",
      ctaUrl: item.ctaUrl || "",
      couponCode: item.couponCode || "",
      frequency: item.frequency,
      priority: item.priority,
      isActive: item.isActive,
      startAt: toDateTimeLocalValue(item.startAt),
      endAt: toDateTimeLocalValue(item.endAt),
      bumpVersion: false,
    })
    setError(null)
    setEditorOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError(null)

    const payload = {
      title: form.title,
      content: form.content,
      displayType: form.displayType,
      preset: form.preset,
      badgeText: form.badgeText || null,
      ctaLabel: form.ctaLabel || null,
      ctaUrl: form.ctaUrl || null,
      couponCode: form.couponCode || null,
      frequency: form.frequency,
      priority: Number(form.priority) || 0,
      isActive: form.isActive,
      startAt: fromDateTimeLocalValue(form.startAt),
      endAt: fromDateTimeLocalValue(form.endAt),
      bumpVersion: form.bumpVersion,
    }

    try {
      const url = form.id ? `/api/admin/announcements/${form.id}` : "/api/admin/announcements"
      const method = form.id ? "PATCH" : "POST"
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || "Không thể lưu thông báo")

      setEditorOpen(false)
      setForm(EMPTY_FORM)
      flashNotice(form.id ? "Đã cập nhật thông báo thành công." : "Đã tạo thông báo mới thành công.")
      await loadAnnouncements()
    } catch (err: any) {
      setError(err?.message || "Lỗi lưu thông báo")
    } finally {
      setSaving(false)
    }
  }

  const handleQuickAction = async (id: string, quickAction: "toggle" | "bumpVersion") => {
    try {
      const res = await fetch(`/api/admin/announcements/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quickAction }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || "Thao tác thất bại")
      flashNotice(
        quickAction === "bumpVersion"
          ? "Đã tăng phiên bản — thông báo sẽ hiện lại cho toàn bộ khách."
          : "Đã cập nhật trạng thái bật/tắt thông báo."
      )
      await loadAnnouncements()
    } catch (err: any) {
      setError(err?.message || "Thao tác thất bại")
    }
  }

  const handleDelete = async (item: AnnouncementDTO) => {
    if (!window.confirm(`Xóa thông báo "${item.title}"?`)) return
    try {
      const res = await fetch(`/api/admin/announcements/${item.id}`, { method: "DELETE" })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || "Không thể xóa thông báo")
      flashNotice("Đã xóa thông báo.")
      await loadAnnouncements()
    } catch (err: any) {
      setError(err?.message || "Không thể xóa thông báo")
    }
  }

  const setQuickDuration = (hours: number) => {
    const start = form.startAt ? new Date(form.startAt) : new Date()
    const end = new Date(start.getTime() + hours * 3600 * 1000)
    setForm((prev) => ({
      ...prev,
      startAt: prev.startAt || toDateTimeLocalValue(start.toISOString()),
      endAt: toDateTimeLocalValue(end.toISOString()),
    }))
  }

  const activeCount = items.filter((i) => i.runtimeStatus === "active").length
  const scheduledCount = items.filter((i) => i.runtimeStatus === "scheduled").length
  const inactiveCount = items.filter((i) => i.runtimeStatus === "paused" || i.runtimeStatus === "expired").length

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5 text-foreground">
            <Megaphone className="w-6 h-6 text-[#E6A66F]" />
            Thông báo hệ thống (Storefront)
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Tạo Popup hoặc Thanh Top Bar cho khách truy cập web — hỗ trợ hẹn giờ, ưu tiên, mã giảm giá 1-click và xem trước trực tiếp.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadAnnouncements}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted text-sm font-medium transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Làm mới
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E6A66F] hover:bg-[#d9955b] text-[#1A1410] text-sm font-semibold transition-colors"
          >
            <Plus className="w-4 h-4" />
            Tạo thông báo
          </button>
        </div>
      </div>

      {/* Alerts */}
      {notice ? (
        <div className="px-4 py-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-sm flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : null}

      {error ? (
        <div className="px-4 py-3 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-sm flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : null}

      {/* Summary Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl border border-border bg-card">
          <div className="text-xs text-muted-foreground">Đang hiển thị trên web</div>
          <div className="text-2xl font-bold text-emerald-400 mt-1">{activeCount}</div>
          <div className="text-[11px] text-muted-foreground mt-1">
            Tối đa 1 Popup + 1 Top Bar ưu tiên cao nhất được hiện
          </div>
        </div>
        <div className="p-4 rounded-xl border border-border bg-card">
          <div className="text-xs text-muted-foreground">Đã hẹn giờ chạy</div>
          <div className="text-2xl font-bold text-sky-400 mt-1">{scheduledCount}</div>
          <div className="text-[11px] text-muted-foreground mt-1">Tự động bật khi đến giờ bắt đầu</div>
        </div>
        <div className="p-4 rounded-xl border border-border bg-card">
          <div className="text-xs text-muted-foreground">Tạm dừng / Hết hạn</div>
          <div className="text-2xl font-bold text-muted-foreground mt-1">{inactiveCount}</div>
          <div className="text-[11px] text-muted-foreground mt-1">Tổng cộng {items.length} thông báo</div>
        </div>
      </div>

      {/* Editor + Live Preview Panel */}
      {editorOpen ? (
        <div className="rounded-2xl border border-[#E6A66F]/30 bg-card overflow-hidden shadow-lg">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between bg-muted/30">
            <div className="flex items-center gap-2 font-semibold text-base">
              <Sparkles className="w-4 h-4 text-[#E6A66F]" />
              {form.id ? "Chỉnh sửa thông báo" : "Tạo thông báo mới"}
            </div>
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 p-5">
            {/* Left: Form */}
            <form onSubmit={handleSave} className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                    Kiểu hiển thị
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { value: "popup", label: "Popup Modal" },
                        { value: "topbar", label: "Thanh Top Bar" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setForm((p) => ({ ...p, displayType: opt.value }))}
                        className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                          form.displayType === opt.value
                            ? "bg-[#E6A66F]/15 border-[#E6A66F] text-[#F5C596]"
                            : "bg-background border-border text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                    Màu sắc / Chủ đề
                  </label>
                  <select
                    value={form.preset}
                    onChange={(e) => setForm((p) => ({ ...p, preset: e.target.value as AnnouncementPreset }))}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm"
                  >
                    {(Object.keys(PRESET_CONFIG) as AnnouncementPreset[]).map((key) => (
                      <option key={key} value={key}>
                        {PRESET_CONFIG[key].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                    Tiêu đề thông báo *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={form.title}
                    onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                    placeholder="VD: Ra mắt gói Muse 30B tự động - Giảm 15%"
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                    Nhãn Badge (tùy chọn)
                  </label>
                  <input
                    type="text"
                    maxLength={24}
                    value={form.badgeText}
                    onChange={(e) => setForm((p) => ({ ...p, badgeText: e.target.value }))}
                    placeholder={PRESET_CONFIG[form.preset].defaultBadge}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  Nội dung chi tiết *
                </label>
                <textarea
                  required
                  rows={4}
                  maxLength={1200}
                  value={form.content}
                  onChange={(e) => setForm((p) => ({ ...p, content: e.target.value }))}
                  placeholder="Nhập nội dung cập nhật, tin hot, hoặc lịch bảo trì (hỗ trợ xuống dòng với Popup)..."
                  className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm resize-y"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                    Mã giảm giá (Copy 1-click)
                  </label>
                  <input
                    type="text"
                    maxLength={32}
                    value={form.couponCode}
                    onChange={(e) => setForm((p) => ({ ...p, couponCode: e.target.value.toUpperCase() }))}
                    placeholder="VD: CAPY15"
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                    Chữ trên nút CTA
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={form.ctaLabel}
                    onChange={(e) => setForm((p) => ({ ...p, ctaLabel: e.target.value }))}
                    placeholder="VD: Săn ngay"
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                    Link nút CTA (/... hoặc https://)
                  </label>
                  <input
                    type="text"
                    value={form.ctaUrl}
                    onChange={(e) => setForm((p) => ({ ...p, ctaUrl: e.target.value }))}
                    placeholder="VD: /muse-vip"
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm"
                  />
                </div>
              </div>

              {/* Scheduling */}
              <div className="p-3.5 rounded-xl bg-muted/30 border border-border space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#E6A66F]" />
                    Hẹn giờ hiển thị (bỏ trống = chạy ngay / không hết hạn)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setQuickDuration(24)}
                      className="px-2 py-0.5 rounded bg-background border border-border text-[11px] hover:border-[#E6A66F]"
                    >
                      +24h
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuickDuration(72)}
                      className="px-2 py-0.5 rounded bg-background border border-border text-[11px] hover:border-[#E6A66F]"
                    >
                      +3 ngày
                    </button>
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, startAt: "", endAt: "" }))}
                      className="px-2 py-0.5 rounded bg-background border border-border text-[11px] text-muted-foreground hover:text-foreground"
                    >
                      Xóa lịch
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-muted-foreground mb-1">Bắt đầu từ</label>
                    <input
                      type="datetime-local"
                      value={form.startAt}
                      onChange={(e) => setForm((p) => ({ ...p, startAt: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-lg bg-background border border-border text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-muted-foreground mb-1">Tự động tắt lúc</label>
                    <input
                      type="datetime-local"
                      value={form.endAt}
                      onChange={(e) => setForm((p) => ({ ...p, endAt: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-lg bg-background border border-border text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Frequency, Priority, Active */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                    Tần suất hiển thị
                  </label>
                  <select
                    value={form.frequency}
                    onChange={(e) => setForm((p) => ({ ...p, frequency: e.target.value as AnnouncementFrequency }))}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm"
                  >
                    <option value="once">1 lần duy nhất</option>
                    <option value="daily">1 lần mỗi 24 giờ</option>
                    <option value="always">Luôn hiện (bảo trì khẩn)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                    Độ ưu tiên (số lớn hơn hiện trước)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={999}
                    value={form.priority}
                    onChange={(e) => setForm((p) => ({ ...p, priority: Number(e.target.value) || 0 }))}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm"
                  />
                </div>

                <div className="flex flex-col justify-end gap-2 pb-1">
                  <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isActive}
                      onChange={(e) => setForm((p) => ({ ...p, isActive: e.target.checked }))}
                      className="rounded border-border"
                    />
                    Bật kích hoạt ngay
                  </label>
                  {form.id ? (
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-[#F5C596] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.bumpVersion}
                        onChange={(e) => setForm((p) => ({ ...p, bumpVersion: e.target.checked }))}
                        className="rounded border-border"
                      />
                      Đẩy lại cho khách đã đóng
                    </label>
                  ) : null}
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="px-4 py-2 rounded-lg border border-border text-sm hover:bg-muted"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-[#E6A66F] hover:bg-[#d9955b] text-[#1A1410] text-sm font-semibold disabled:opacity-50"
                >
                  {saving ? "Đang lưu..." : form.id ? "Lưu thay đổi" : "Đăng thông báo"}
                </button>
              </div>
            </form>

            {/* Right: Live Preview */}
            <div className="lg:col-span-5 flex flex-col">
              <div className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5 mb-2.5">
                <Eye className="w-3.5 h-3.5 text-[#E6A66F]" />
                Xem trước trực tiếp ({form.displayType === "popup" ? "Popup Modal" : "Thanh Top Bar"})
              </div>
              <div className="flex-1 rounded-xl border border-dashed border-border bg-[#110F0E] p-4 flex items-center justify-center min-h-[280px]">
                {form.displayType === "topbar" ? (
                  <div className="w-full rounded-lg overflow-hidden border border-white/10">
                    <AnnouncementTopBarCard
                      item={{
                        title: form.title,
                        content: form.content,
                        preset: form.preset,
                        badgeText: form.badgeText || null,
                        ctaLabel: form.ctaLabel || null,
                        ctaUrl: form.ctaUrl || null,
                        couponCode: form.couponCode || null,
                        frequency: form.frequency,
                      }}
                      isPreview
                    />
                  </div>
                ) : (
                  <AnnouncementPopupCard
                    item={{
                      title: form.title,
                      content: form.content,
                      preset: form.preset,
                      badgeText: form.badgeText || null,
                      ctaLabel: form.ctaLabel || null,
                      ctaUrl: form.ctaUrl || null,
                      couponCode: form.couponCode || null,
                      frequency: form.frequency,
                    }}
                    isPreview
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* List Table */}
      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border flex items-center justify-between">
          <h2 className="text-sm font-semibold">Danh sách thông báo ({items.length})</h2>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-muted-foreground">Đang tải thông báo...</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Megaphone className="w-8 h-8 text-muted-foreground/50 mx-auto" />
            <p className="text-sm font-medium">Chưa có thông báo hệ thống nào</p>
            <p className="text-xs text-muted-foreground">
              Bấm &ldquo;Tạo thông báo&rdquo; để đăng tin HOT, khuyến mãi hoặc lịch bảo trì cho khách vào web.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {items.map((item) => {
              const statusMeta = STATUS_META[item.runtimeStatus]
              const StatusIcon = statusMeta.icon
              const presetMeta = PRESET_CONFIG[item.preset] || PRESET_CONFIG.hot

              return (
                <div
                  key={item.id}
                  className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-muted/20 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${statusMeta.className}`}
                      >
                        <StatusIcon className="w-3 h-3" />
                        {statusMeta.label}
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-muted text-foreground">
                        {item.displayType === "topbar" ? "Top Bar" : "Popup"}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${presetMeta.badgeClass}`}>
                        {item.badgeText || presetMeta.defaultBadge}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        Ưu tiên: <strong className="text-foreground">{item.priority}</strong> · {FREQUENCY_LABELS[item.frequency]} · v{item.version}
                      </span>
                    </div>

                    <div className="font-semibold text-sm text-foreground">{item.title}</div>
                    <p className="text-xs text-muted-foreground line-clamp-2">{item.content}</p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground pt-0.5">
                      <span>Bắt đầu: {formatViDateTime(item.startAt)}</span>
                      <span>Kết thúc: {formatViDateTime(item.endAt)}</span>
                      {item.couponCode ? (
                        <span className="font-mono text-[#F5C596]">Mã: {item.couponCode}</span>
                      ) : null}
                      {item.ctaLabel && item.ctaUrl ? (
                        <span>
                          CTA: {item.ctaLabel} ({item.ctaUrl})
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleQuickAction(item.id, "toggle")}
                      title={item.isActive ? "Tạm dừng" : "Kích hoạt lại"}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                        item.isActive
                          ? "border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10"
                          : "border-border text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      {item.isActive ? "Đang bật" : "Đã tắt"}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleQuickAction(item.id, "bumpVersion")}
                      title="Tăng phiên bản để hiển thị lại cho những khách đã bấm đóng"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border hover:border-[#E6A66F]/50 text-xs font-medium text-[#F5C596] transition-colors"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Đẩy lại
                    </button>

                    <button
                      type="button"
                      onClick={() => openEdit(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border hover:bg-muted text-xs font-medium"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Sửa
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDelete(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-500/25 text-red-400 hover:bg-red-500/10 text-xs font-medium"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Xóa
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
