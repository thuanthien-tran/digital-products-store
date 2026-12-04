"use client"

import Link from "next/link"
import { useCallback, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useToast } from "@/hooks/use-toast"
import {
  AlertTriangle,
  Check,
  Copy,
  KeyRound,
  Loader2,
  RotateCcw,
  Search,
  Sparkles,
  X,
  Zap,
} from "lucide-react"

type JobStatus =
  | "queued"
  | "running"
  | "waiting_otp"
  | "otp_submitted"
  | "completing"
  | "completed"
  | "need_admin"
  | "failed"
  | "cancelled"

interface InviteLookupJob {
  id: string
  email: string
  status: JobStatus
  step: string | null
  otpError: string | null
  errorMessage: string | null
  workerLog?: string | null
  inviteCode: string | null
  inviteUses: string | null
  accountState: "created" | "existing" | null
  updatedAt: string
  createdAt: string
}

function parseRemainingSlots(inviteUses: string | null): number | null {
  if (!inviteUses) return null
  const m = inviteUses.match(/(\d+)\s*\/\s*(\d+)/)
  if (!m) return null
  const used = parseInt(m[1], 10)
  const max = parseInt(m[2], 10)
  if (!Number.isFinite(used) || !Number.isFinite(max)) return null
  return Math.max(0, max - used)
}

const ACTIVE_STATUSES = new Set<JobStatus>([
  "queued",
  "running",
  "waiting_otp",
  "otp_submitted",
  "completing",
])

const STATUS_LABELS: Record<JobStatus, string> = {
  queued: "Đang chờ Worker",
  running: "Đang xử lý",
  waiting_otp: "Chờ nhập OTP",
  otp_submitted: "Đang xác thực OTP",
  completing: "Đang lấy mã mời",
  completed: "Thành công",
  need_admin: "Cần kiểm tra",
  failed: "Thất bại",
  cancelled: "Đã hủy",
}

const STATUS_BADGE_CLASSES: Record<JobStatus, string> = {
  queued: "bg-slate-500/15 text-slate-300 border-slate-500/30",
  running: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  waiting_otp: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  otp_submitted: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  completing: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  completed: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  need_admin: "bg-orange-500/15 text-orange-300 border-orange-500/30",
  failed: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  cancelled: "bg-zinc-500/15 text-zinc-400 border-zinc-500/30",
}

function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, seconds)
  const mins = Math.floor(clamped / 60)
  const secs = clamped % 60
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      day: "2-digit",
      month: "2-digit",
    })
  } catch {
    return iso
  }
}

export function MuseInviteLookupCard() {
  const { toast } = useToast()
  const [email, setEmail] = useState("")
  const [otp, setOtp] = useState("")
  const [activeJob, setActiveJob] = useState<InviteLookupJob | null>(null)
  const [recentJobs, setRecentJobs] = useState<InviteLookupJob[]>([])
  const [loadingStart, setLoadingStart] = useState(false)
  const [loadingOtp, setLoadingOtp] = useState(false)
  const [loadingResend, setLoadingResend] = useState(false)
  const [loadingCancel, setLoadingCancel] = useState(false)
  const [loadingBuff30B, setLoadingBuff30B] = useState(false)
  const [buffedJobIds, setBuffedJobIds] = useState<Record<string, string>>({})
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [countdownSec, setCountdownSec] = useState(300)
  const [dismissedAlertJobId, setDismissedAlertJobId] = useState<string | null>(null)

  const isWarningPopupJob =
    Boolean(activeJob) &&
    activeJob?.status === "failed" &&
    (activeJob?.step === "meta_linked_warning" ||
      activeJob?.step === "invalid_email" ||
      activeJob?.step === "account_creation_blocked" ||
      activeJob?.step === "otp_locked" ||
      activeJob?.step === "access_limited")
  const showWarningPopup = Boolean(isWarningPopupJob && activeJob && dismissedAlertJobId !== activeJob.id)

  const parsedMetaCount = (() => {
    if (!activeJob?.workerLog) return null
    const m = activeJob.workerLog.match(/^META_LINKED_WARNING\|(\d+)\|/)
    return m ? parseInt(m[1], 10) : null
  })()

  const fetchRecentJobs = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/muse-invite", { cache: "no-store" })
      const data = await res.json()
      if (data?.success && Array.isArray(data.jobs)) {
        setRecentJobs(data.jobs)
        return data.jobs as InviteLookupJob[]
      }
    } catch {
      // ignore transient network errors
    }
    return null
  }, [])

  // Load recent lookups on mount
  useEffect(() => {
    let mounted = true
    fetch("/api/admin/muse-invite", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (!mounted || !data?.success || !Array.isArray(data.jobs)) return
        const jobs = data.jobs as InviteLookupJob[]
        setRecentJobs(jobs)
        const running = jobs.find((j) => ACTIVE_STATUSES.has(j.status))
        if (running) {
          setActiveJob((prev) => prev ?? running)
        }
      })
      .catch(() => {
        // ignore transient network errors
      })
    return () => {
      mounted = false
    }
  }, [])

  // Poll active job every 2s while active
  const activeJobId = activeJob?.id ?? null
  const activeJobStatus = activeJob?.status ?? null
  const isJobActive = activeJobStatus ? ACTIVE_STATUSES.has(activeJobStatus) : false

  useEffect(() => {
    if (!activeJobId || !isJobActive) return

    let cancelled = false
    const poll = async () => {
      try {
        const res = await fetch(
          `/api/admin/muse-invite?id=${encodeURIComponent(activeJobId)}`,
          { cache: "no-store" }
        )
        const data = await res.json()
        if (cancelled || !data?.success || !data.job) return
        const nextJob = data.job as InviteLookupJob
        setActiveJob(nextJob)
        if (!ACTIVE_STATUSES.has(nextJob.status)) {
          void fetchRecentJobs()
        }
      } catch {
        // ignore transient polling error
      }
    }

    const timer = setInterval(poll, 2000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [activeJobId, isJobActive, fetchRecentJobs])

  // 5-minute countdown when waiting_otp
  const waitingOtpUpdatedAt =
    activeJob?.status === "waiting_otp" ? activeJob.updatedAt : null

  useEffect(() => {
    if (!waitingOtpUpdatedAt) return

    const updateRemaining = () => {
      const elapsed = Math.floor(
        (Date.now() - new Date(waitingOtpUpdatedAt).getTime()) / 1000
      )
      setCountdownSec(Math.max(0, 300 - elapsed))
    }

    const initialTimer = setTimeout(updateRemaining, 0)
    const interval = setInterval(updateRemaining, 1000)
    return () => {
      clearTimeout(initialTimer)
      clearInterval(interval)
    }
  }, [waitingOtpUpdatedAt])

  const handleCopy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      toast({
        title: "Đã sao chép",
        description: `Mã mời ${value} đã được copy vào clipboard.`,
      })
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev))
      }, 2000)
    } catch {
      toast({
        variant: "destructive",
        title: "Không thể sao chép",
        description: "Vui lòng copy thủ công.",
      })
    }
  }

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = email.trim().toLowerCase()
    if (!trimmed) {
      toast({
        variant: "destructive",
        title: "Thiếu email",
        description: "Vui lòng nhập email tài khoản Muse AI cần tra cứu.",
      })
      return
    }

    setLoadingStart(true)
    try {
      const res = await fetch("/api/admin/muse-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start", email: trimmed }),
      })
      const data = await res.json()
      if (!res.ok || !data?.success) {
        toast({
          variant: "destructive",
          title: "Không thể khởi tạo tra cứu",
          description: data?.error || "Đã có lỗi xảy ra.",
        })
        return
      }
      setActiveJob(data.job as InviteLookupJob)
      setOtp("")
      void fetchRecentJobs()
    } catch {
      toast({
        variant: "destructive",
        title: "Lỗi kết nối",
        description: "Không thể gửi yêu cầu tới máy chủ.",
      })
    } finally {
      setLoadingStart(false)
    }
  }

  const handleSubmitOtp = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeJob) return
    const cleanedOtp = otp.replace(/\D/g, "")
    if (cleanedOtp.length !== 6) {
      toast({
        variant: "destructive",
        title: "Mã OTP không hợp lệ",
        description: "Vui lòng nhập đủ 6 chữ số OTP.",
      })
      return
    }

    setLoadingOtp(true)
    try {
      const res = await fetch("/api/admin/muse-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "submit_otp",
          jobId: activeJob.id,
          otp: cleanedOtp,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data?.success) {
        toast({
          variant: "destructive",
          title: "Gửi OTP thất bại",
          description: data?.error || "Đã có lỗi xảy ra.",
        })
        return
      }
      setActiveJob(data.job as InviteLookupJob)
      setOtp("")
    } catch {
      toast({
        variant: "destructive",
        title: "Lỗi kết nối",
        description: "Không thể gửi OTP tới máy chủ.",
      })
    } finally {
      setLoadingOtp(false)
    }
  }

  const handleResendOtp = async () => {
    if (!activeJob) return
    setLoadingResend(true)
    try {
      const res = await fetch("/api/admin/muse-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resend_otp", jobId: activeJob.id }),
      })
      const data = await res.json()
      if (!res.ok || !data?.success) {
        toast({
          variant: "destructive",
          title: "Không thể gửi lại OTP",
          description: data?.error || "Đã có lỗi xảy ra.",
        })
        return
      }
      setActiveJob(data.job as InviteLookupJob)
      toast({
        title: "Đã yêu cầu gửi lại OTP",
        description: "Worker sẽ nhấn gửi lại mã trên Muse AI.",
      })
    } catch {
      toast({
        variant: "destructive",
        title: "Lỗi kết nối",
        description: "Không thể gửi yêu cầu tới máy chủ.",
      })
    } finally {
      setLoadingResend(false)
    }
  }

  const handleCancel = async () => {
    if (!activeJob) return
    setLoadingCancel(true)
    try {
      const res = await fetch("/api/admin/muse-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", jobId: activeJob.id }),
      })
      const data = await res.json()
      if (!res.ok || !data?.success) {
        toast({
          variant: "destructive",
          title: "Không thể hủy phiên",
          description: data?.error || "Đã có lỗi xảy ra.",
        })
        return
      }
      setActiveJob(data.job as InviteLookupJob)
      void fetchRecentJobs()
    } catch {
      toast({
        variant: "destructive",
        title: "Lỗi kết nối",
        description: "Không thể hủy phiên tra cứu.",
      })
    } finally {
      setLoadingCancel(false)
    }
  }

  const handleTriggerBuff30B = async () => {
    if (!activeJob || !activeJob.inviteCode) return
    setLoadingBuff30B(true)
    try {
      const res = await fetch("/api/admin/muse-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "buff_30b", jobId: activeJob.id, amountB: 30 }),
      })
      const data = await res.json()
      if (!res.ok || !data?.success) {
        toast({
          variant: "destructive",
          title: "Gửi lệnh Buff 30B thất bại",
          description: data?.error || "Không thể gửi lệnh sang AccGiaRe API.",
        })
        return
      }
      if (data.job) {
        setActiveJob(data.job as InviteLookupJob)
      }
      const orderNum = data.buff?.orderNumber || "OK"
      setBuffedJobIds((prev) => ({ ...prev, [activeJob.id]: String(orderNum) }))
      toast({
        title: `Đã đẩy lệnh Buff 30B (#${orderNum})`,
        description: `Mã mời ${activeJob.inviteCode} đang được AccGiaRe tự động bơm 30B Token.`,
      })
      void fetchRecentJobs()
    } catch {
      toast({
        variant: "destructive",
        title: "Lỗi kết nối",
        description: "Không thể gọi API Buff 30B AccGiaRe.",
      })
    } finally {
      setLoadingBuff30B(false)
    }
  }

  return (
    <section className="rounded-xl border border-border/60 bg-card/80 p-6 space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
            <Sparkles className="h-3.5 w-3.5" />
            Công cụ nội bộ Admin • Tạo Acc & Lấy Mã Mời (Không tạo đơn)
          </div>
          <h2 className="text-xl font-bold tracking-tight">
            Tạo Acc Muse & Lấy Mã Mời (Nội bộ)
          </h2>
          <p className="text-sm text-muted-foreground">
            Tạo tài khoản Muse AI mới (hoặc đăng nhập acc sẵn có) qua Worker + WireGuard VPN, đồng thời cào lấy luôn mã mời 6 ký tự và kiểm tra lượt dùng để nạp Token / Buff 30B.
          </p>
        </div>
      </div>

      {/* Form nhập Email */}
      <form onSubmit={handleStart} className="flex flex-col gap-3 sm:flex-row">
        <Input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Nhập Gmail tài khoản Muse AI (vd: example@gmail.com)"
          disabled={loadingStart || isJobActive}
          className="flex-1"
        />
        <Button
          type="submit"
          disabled={loadingStart || isJobActive}
          className="gap-2 shrink-0"
        >
          {loadingStart ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Search className="h-4 w-4" />
          )}
          {isJobActive ? "Đang chạy phiên..." : "Bắt đầu lấy mã mời"}
        </Button>
      </form>

      {/* Trạng thái phiên đang theo dõi */}
      {activeJob && (
        <div className="rounded-lg border border-border/70 bg-background/60 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs text-muted-foreground">Email đang tra cứu</div>
              <div className="font-mono text-sm font-medium">{activeJob.email}</div>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_BADGE_CLASSES[activeJob.status]}`}
              >
                {ACTIVE_STATUSES.has(activeJob.status) && (
                  <Loader2 className="h-3 w-3 animate-spin" />
                )}
                {STATUS_LABELS[activeJob.status]}
              </span>
              {ACTIVE_STATUSES.has(activeJob.status) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleCancel}
                  disabled={loadingCancel}
                  className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                >
                  <X className="h-3.5 w-3.5 mr-1" />
                  Hủy
                </Button>
              )}
            </div>
          </div>

          {activeJob.step && (
            <div className="space-y-1">
              <div className="text-xs text-muted-foreground">
                Tiến trình: <span className="text-foreground font-mono">{activeJob.step}</span>
              </div>
              {activeJob.workerLog && !activeJob.workerLog.startsWith("META_LINKED_WARNING|") && (
                <div className="text-xs text-sky-300/90 bg-sky-500/10 border border-sky-500/20 rounded-md px-2.5 py-1.5 break-words">
                  {activeJob.workerLog}
                </div>
              )}
            </div>
          )}

          {/* Nhập OTP khi waiting_otp */}
          {activeJob.status === "waiting_otp" && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-amber-300">
                  <KeyRound className="h-4 w-4" />
                  Nhập mã OTP 6 số từ Gmail
                </div>
                <span className="font-mono text-xs text-amber-200/80">
                  Còn lại: {formatCountdown(countdownSec)}
                </span>
              </div>

              {activeJob.otpError && (
                <div className="rounded border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                  {activeJob.otpError}
                </div>
              )}

              <form
                onSubmit={handleSubmitOtp}
                className="flex flex-col gap-2 sm:flex-row"
              >
                <Input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                  placeholder="Nhập 6 chữ số OTP"
                  className="font-mono tracking-widest sm:max-w-[200px]"
                  disabled={loadingOtp}
                />
                <Button
                  type="submit"
                  disabled={loadingOtp || otp.length !== 6}
                  className="gap-2"
                >
                  {loadingOtp && <Loader2 className="h-4 w-4 animate-spin" />}
                  Xác nhận OTP
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleResendOtp}
                  disabled={loadingResend}
                  className="gap-2"
                >
                  {loadingResend ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <RotateCcw className="h-4 w-4" />
                  )}
                  Gửi lại OTP
                </Button>
              </form>
            </div>
          )}

          {/* Kết quả Invite Code */}
          {activeJob.status === "completed" && activeJob.inviteCode && (() => {
            const remaining = parseRemainingSlots(activeJob.inviteUses)
            const enoughFor30B = remaining === null || remaining >= 30
            return (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium uppercase tracking-wider text-emerald-300/80">
                      Mã mời Muse AI
                    </span>
                    {activeJob.accountState && (
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                          activeJob.accountState === "created"
                            ? "border-emerald-400/40 bg-emerald-500/20 text-emerald-200"
                            : "border-sky-400/40 bg-sky-500/20 text-sky-200"
                        }`}
                      >
                        {activeJob.accountState === "created" ? "Acc mới tạo" : "Acc đã tồn tại"}
                      </span>
                    )}
                    {remaining !== null && (
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                          enoughFor30B
                            ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                            : "border-rose-400/40 bg-rose-500/20 text-rose-200"
                        }`}
                      >
                        {enoughFor30B
                          ? `Đủ ${remaining} lượt (Sẵn sàng Buff 30B)`
                          : `Chỉ còn ${remaining} lượt (Không đủ 30B)`}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono text-2xl font-bold tracking-widest text-emerald-300">
                      {activeJob.inviteCode}
                    </span>
                    {activeJob.inviteUses && (
                      <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-200">
                        Lượt dùng: {activeJob.inviteUses}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      handleCopy(activeJob.inviteCode!, `active-${activeJob.id}`)
                    }
                    className="gap-2 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/20"
                  >
                    {copiedKey === `active-${activeJob.id}` ? (
                      <Check className="h-4 w-4" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                    {copiedKey === `active-${activeJob.id}`
                      ? "Đã sao chép"
                      : "Copy mã mời"}
                  </Button>
                  <Button
                    type="button"
                    onClick={handleTriggerBuff30B}
                    disabled={loadingBuff30B || Boolean(buffedJobIds[activeJob.id])}
                    className="gap-2 bg-amber-500 text-slate-950 hover:bg-amber-400 font-semibold"
                  >
                    {loadingBuff30B ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Zap className="h-4 w-4" />
                    )}
                    {buffedJobIds[activeJob.id]
                      ? `Đã đẩy Buff 30B (#${buffedJobIds[activeJob.id]})`
                      : "Bơm 30B ngay (AccGiaRe API)"}
                  </Button>
                  <Button asChild variant="outline" size="sm" className="gap-1.5">
                    <Link
                      href={`/buff-muse?code=${encodeURIComponent(activeJob.inviteCode)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Mở trang Buff
                    </Link>
                  </Button>
                </div>
              </div>
            )
          })()}

          {/* Lỗi */}
          {(activeJob.status === "failed" || activeJob.status === "need_admin") &&
            activeJob.errorMessage && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {activeJob.errorMessage}
              </div>
            )}
        </div>
      )}

      {/* Lịch sử 10 lượt tra cứu gần nhất */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-muted-foreground">
            Lịch sử tra cứu gần đây (10 lượt mới nhất)
          </h3>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void fetchRecentJobs()}
            className="h-7 px-2 text-xs text-muted-foreground"
          >
            <RotateCcw className="h-3.5 w-3.5 mr-1" />
            Làm mới
          </Button>
        </div>

        {recentJobs.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border/60 p-4 text-center text-xs text-muted-foreground">
            Chưa có lượt tra cứu mã mời nào.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border/60">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Email</th>
                  <th className="px-3 py-2 font-medium">Loại Acc</th>
                  <th className="px-3 py-2 font-medium">Trạng thái</th>
                  <th className="px-3 py-2 font-medium">Mã mời</th>
                  <th className="px-3 py-2 font-medium">Lượt</th>
                  <th className="px-3 py-2 font-medium">Thời gian</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {recentJobs.map((job) => (
                  <tr
                    key={job.id}
                    onClick={() => setActiveJob(job)}
                    className="cursor-pointer transition-colors hover:bg-muted/30"
                  >
                    <td className="px-3 py-2.5 font-mono">{job.email}</td>
                    <td className="px-3 py-2.5">
                      {job.accountState ? (
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                            job.accountState === "created"
                              ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                              : "border-sky-500/30 bg-sky-500/15 text-sky-300"
                          }`}
                        >
                          {job.accountState === "created" ? "Acc mới" : "Acc có sẵn"}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${STATUS_BADGE_CLASSES[job.status]}`}
                      >
                        {STATUS_LABELS[job.status]}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      {job.inviteCode ? (
                        <div className="inline-flex items-center gap-1.5">
                          <span className="font-mono font-semibold text-emerald-300">
                            {job.inviteCode}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              void handleCopy(job.inviteCode!, `row-${job.id}`)
                            }}
                            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                            title="Copy mã mời"
                          >
                            {copiedKey === `row-${job.id}` ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-muted-foreground">
                      {job.inviteUses ?? "—"}
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground">
                      {formatTime(job.updatedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Popup cảnh báo hệ thống (Email không hợp lệ / Gmail liên kết nhiều tài khoản Meta) */}
      {showWarningPopup && activeJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-[#121D22] p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-bold text-amber-200">
                    {activeJob.step === "meta_linked_warning"
                      ? "Cảnh báo Gmail liên kết Meta"
                      : activeJob.step === "account_creation_blocked"
                      ? "Meta từ chối tạo tài khoản mới"
                      : activeJob.step === "otp_locked"
                      ? "Tạm khóa xác thực OTP"
                      : activeJob.step === "access_limited"
                      ? "Giới hạn quyền truy cập Muse"
                      : "Email không hợp lệ trên Muse.ai"}
                  </h3>
                  {parsedMetaCount !== null && (
                    <span className="inline-flex items-center rounded-full border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                      {parsedMetaCount} profile liên kết
                    </span>
                  )}
                </div>
                <p className="text-xs font-mono text-muted-foreground mt-0.5 truncate">
                  {activeJob.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDismissedAlertJobId(activeJob.id)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Đóng cảnh báo"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3.5 text-sm text-amber-100 leading-relaxed">
              {activeJob.errorMessage ||
                "Dùng Gmail trắng thông tin chưa liên kết Meta để tránh rủi ro bị khóa tài khoản."}
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDismissedAlertJobId(activeJob.id)}
              >
                Đóng
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setDismissedAlertJobId(activeJob.id)
                  setEmail("")
                }}
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold"
              >
                Đổi Gmail trắng khác
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
