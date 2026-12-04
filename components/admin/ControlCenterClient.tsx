"use client"

import Link from "next/link"
import { useCallback, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useToast } from "@/hooks/use-toast"
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Monitor,
  RefreshCw,
  Search,
  Server,
  Shield,
  ShieldAlert,
  Smartphone,
  Trash2,
  Users,
  X,
} from "lucide-react"

type SectionKey = "overview" | "visitors" | "security" | "operations"
type SecurityTab = "events" | "rules" | "sessions" | "audit"

interface OverviewData {
  kpis: {
    activeVisitors5m: number
    visitors24h: number
    pageViews24h: number
    securityEvents24h: number
    activeSecurityRules: number
  }
  topCountries: Array<{ country: string; count: number }>
  topRoutes: Array<{ route: string; count: number }>
  deviceBreakdown: Array<{ deviceType: string; count: number }>
  recentActivity: Array<{
    id: string
    visitorId: string
    ip: string
    eventType: string
    routeTemplate: string
    referrerHost: string | null
    createdAt: string
  }>
  health: {
    storeDb: { status: string; latencyMs: number | null; sizeBytes: number | null }
    analyticsDb: {
      status: string
      latencyMs: number | null
      sizeBytes: number
      walSizeBytes: number
      error: string | null
    }
    museWorker: {
      status: string
      workerName: string | null
      vpnCountry: string | null
      lastHeartbeatAt: string | null
    }
    host: {
      platform: string
      nodeVersion: string
      uptimeSec: number
      cpuCount: number
      loadAvg1m: number | null
      memoryUsedPct: number | null
      memoryTotalMb: number
      memoryFreeMb: number
    }
    telemetryBuffer: {
      queueLength: number
      maxQueueSize: number
      droppedEvents: number
      flushedBatches: number
      totalFlushedEvents: number
    }
  }
}

interface VisitorRow {
  id: string
  firstSeenAt: string
  lastSeenAt: string
  isOnline: boolean
  totalSessions: number
  totalPageViews: number
  isReturning: boolean
  isBot: boolean
  lastIp: string
  lastCountry: string | null
  lastRegion: string | null
  lastCity: string | null
  lastIsp: string | null
  lastDeviceType: string
  lastBrowser: string
  lastOs: string
}

interface SecurityRule {
  id: string
  version: number
  ruleType: string
  target: string
  scope: string
  priority: number
  dryRun: boolean
  reason: string
  createdBy: string
  expiresAt: string | null
  isActive: boolean
  hitCount: number
  createdAt: string
}

interface SecurityEventRow {
  id: string
  ip: string
  severity: string
  category: string
  signalType: string
  riskDelta: number
  reasons: string[]
  routeTemplate: string
  summary: string
  dryRun: boolean
  createdAt: string
}

interface HighRiskIpRow {
  ip: string
  country: string | null
  city: string | null
  isp: string | null
  securityEventCount: number
  requestCount24h: number
  riskScore: number
  riskLevel: string
  lastSeenAt: string
}

interface AdminSessionRow {
  id: string
  username: string
  ip: string
  deviceSummary: string | null
  createdAt: string
  lastActivityAt: string
  expiresAt: string
  revokedAt: string | null
  revokeReason: string | null
  isCurrent: boolean
  isActive: boolean
}

interface AuditLogRow {
  id: string
  seq: number
  actor: string
  action: string
  resourceType: string
  resourceId: string
  result: string
  sourceIp: string
  entryHash: string
  createdAt: string
}

interface FeatureFlagRow {
  key: string
  enabled: boolean
  description: string
  category: string
  updatedBy: string | null
  updatedAt: string | null
}

function fmtBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return "N/A"
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "—"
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

export function ControlCenterClient({ activeSection }: { activeSection: SectionKey }) {
  const { toast } = useToast()

  // Overview
  const [overview, setOverview] = useState<OverviewData | null>(null)
  const [loadingOverview, setLoadingOverview] = useState(false)

  // Visitors
  const [visitors, setVisitors] = useState<VisitorRow[]>([])
  const [visitorTotal, setVisitorTotal] = useState(0)
  const [visitorPage, setVisitorPage] = useState(1)
  const [visitorQuery, setVisitorQuery] = useState("")
  const [visitorDevice, setVisitorDevice] = useState("")
  const [visitorOnlineOnly, setVisitorOnlineOnly] = useState(false)
  const [visitorHideBots, setVisitorHideBots] = useState(true)
  const [loadingVisitors, setLoadingVisitors] = useState(false)
  const [selectedVisitorId, setSelectedVisitorId] = useState<string | null>(null)
  const [visitorDetail, setVisitorDetail] = useState<Record<string, unknown> | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)

  // Security
  const [securityTab, setSecurityTab] = useState<SecurityTab>("events")
  const [rules, setRules] = useState<SecurityRule[]>([])
  const [currentAdminIp, setCurrentAdminIp] = useState("")
  const [emergencyBypass, setEmergencyBypass] = useState(false)
  const [secEvents, setSecEvents] = useState<SecurityEventRow[]>([])
  const [highRiskIps, setHighRiskIps] = useState<HighRiskIpRow[]>([])
  const [adminSessions, setAdminSessions] = useState<AdminSessionRow[]>([])
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([])
  const [auditIntegrity, setAuditIntegrity] = useState<{
    valid: boolean
    checkedCount: number
    brokenAtSeq: number | null
    latestSeq: number
  } | null>(null)
  const [verifyingChain, setVerifyingChain] = useState(false)

  // New rule form
  const [ruleType, setRuleType] = useState("temp_ban")
  const [ruleTarget, setRuleTarget] = useState("")
  const [ruleScope, setRuleScope] = useState("all")
  const [ruleReason, setRuleReason] = useState("")
  const [ruleDryRun, setRuleDryRun] = useState(true)
  const [ruleExpireMin, setRuleExpireMin] = useState("60")
  const [savingRule, setSavingRule] = useState(false)

  // Operations / Flags
  const [flags, setFlags] = useState<FeatureFlagRow[]>([])
  const [pruning, setPruning] = useState(false)

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true)
    try {
      const res = await fetch("/api/admin/control-center/overview", { cache: "no-store" })
      const data = await res.json()
      if (data?.success) {
        setOverview(data)
        if (Array.isArray(data.flags)) setFlags(data.flags)
      }
    } catch {
      // ignore transient network errors
    } finally {
      setLoadingOverview(false)
    }
  }, [])

  const loadVisitors = useCallback(async () => {
    setLoadingVisitors(true)
    try {
      const sp = new URLSearchParams({
        page: String(visitorPage),
        limit: "25",
        hideBots: visitorHideBots ? "1" : "0",
      })
      if (visitorQuery.trim()) sp.set("q", visitorQuery.trim())
      if (visitorDevice) sp.set("device", visitorDevice)
      if (visitorOnlineOnly) sp.set("online", "1")
      const res = await fetch(`/api/admin/control-center/visitors?${sp.toString()}`, {
        cache: "no-store",
      })
      const data = await res.json()
      if (data?.success) {
        setVisitors(data.rows || [])
        setVisitorTotal(Number(data.total || 0))
      }
    } catch {
      // ignore
    } finally {
      setLoadingVisitors(false)
    }
  }, [visitorPage, visitorQuery, visitorDevice, visitorOnlineOnly, visitorHideBots])

  const loadSecurity = useCallback(async () => {
    try {
      const [rRes, eRes, sRes, aRes] = await Promise.all([
        fetch("/api/admin/control-center/security/rules", { cache: "no-store" }),
        fetch("/api/admin/control-center/security/events", { cache: "no-store" }),
        fetch("/api/admin/control-center/sessions", { cache: "no-store" }),
        fetch("/api/admin/control-center/audit?limit=40", { cache: "no-store" }),
      ])
      const [rData, eData, sData, aData] = await Promise.all([
        rRes.json(),
        eRes.json(),
        sRes.json(),
        aRes.json(),
      ])
      if (rData?.success) {
        setRules(rData.rules || [])
        setCurrentAdminIp(rData.currentAdminIp || "")
        setEmergencyBypass(Boolean(rData.emergencyBypassActive))
      }
      if (eData?.success) {
        setSecEvents(eData.events || [])
        setHighRiskIps(eData.highRiskIps || [])
      }
      if (sData?.success) setAdminSessions(sData.sessions || [])
      if (aData?.success) setAuditLogs(aData.rows || [])
    } catch {
      // ignore
    }
  }, [])

  // Initial load + controlled 5s polling on Overview only while tab is visible
  useEffect(() => {
    const timer = setTimeout(() => {
      if (activeSection === "overview" || activeSection === "operations") {
        void loadOverview()
      }
      if (activeSection === "visitors") {
        void loadVisitors()
      }
      if (activeSection === "security") {
        void loadSecurity()
      }
    }, 0)
    return () => clearTimeout(timer)
  }, [activeSection, loadOverview, loadVisitors, loadSecurity])

  useEffect(() => {
    if (activeSection !== "overview") return
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void loadOverview()
      }
    }, 5000)
    return () => clearInterval(timer)
  }, [activeSection, loadOverview])

  const openVisitorDrawer = async (id: string) => {
    setSelectedVisitorId(id)
    setVisitorDetail(null)
    setLoadingDetail(true)
    try {
      const res = await fetch(`/api/admin/control-center/visitors/${encodeURIComponent(id)}`, {
        cache: "no-store",
      })
      const data = await res.json()
      if (data?.success) setVisitorDetail(data)
    } catch {
      toast({ variant: "destructive", title: "Không thể tải chi tiết khách truy cập" })
    } finally {
      setLoadingDetail(false)
    }
  }

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!ruleTarget.trim()) return
    setSavingRule(true)
    try {
      const res = await fetch("/api/admin/control-center/security/rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ruleType,
          target: ruleTarget.trim(),
          scope: ruleScope,
          dryRun: ruleDryRun,
          reason: ruleReason.trim() || "Tạo từ Security Center",
          expiresInMinutes: ruleType === "temp_ban" ? Number(ruleExpireMin) || 60 : null,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data?.success) {
        toast({
          variant: "destructive",
          title: "Không thể tạo quy tắc",
          description: data?.error || "Đã có lỗi xảy ra.",
        })
        return
      }
      setRuleTarget("")
      setRuleReason("")
      toast({
        title: "Đã lưu quy tắc bảo mật",
        description:
          Array.isArray(data.conflicts) && data.conflicts.length > 0
            ? `Cảnh báo xung đột: ${data.conflicts.join(" | ")}`
            : ruleDryRun
            ? "Đang chạy ở chế độ Dry-run (chỉ ghi log, chưa chặn)."
            : "Quy tắc đã có hiệu lực.",
      })
      void loadSecurity()
    } finally {
      setSavingRule(false)
    }
  }

  const handleToggleRule = async (rule: SecurityRule, patch: { isActive?: boolean; dryRun?: boolean }) => {
    const res = await fetch("/api/admin/control-center/security/rules", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: rule.id, ...patch }),
    })
    const data = await res.json()
    if (res.ok && data?.success) {
      void loadSecurity()
      toast({ title: "Đã cập nhật quy tắc bảo mật" })
    }
  }

  const handleRevokeSession = async (mode: "single" | "others", sessionId?: string) => {
    const res = await fetch("/api/admin/control-center/sessions", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, sessionId }),
    })
    const data = await res.json()
    if (res.ok && data?.success) {
      toast({
        title: mode === "others" ? "Đã thu hồi toàn bộ phiên khác" : "Đã thu hồi phiên đăng nhập",
      })
      void loadSecurity()
    }
  }

  const handleVerifyAuditChain = async () => {
    setVerifyingChain(true)
    try {
      const res = await fetch("/api/admin/control-center/audit?verify=1&limit=40", {
        cache: "no-store",
      })
      const data = await res.json()
      if (data?.success) {
        setAuditLogs(data.rows || [])
        setAuditIntegrity(data.integrity || null)
        toast({
          title: data.integrity?.valid
            ? "Chuỗi SHA-256 Audit Log toàn vẹn 100%"
            : "Phát hiện sai lệch chuỗi Audit Log!",
          variant: data.integrity?.valid ? "default" : "destructive",
        })
      }
    } finally {
      setVerifyingChain(false)
    }
  }

  const handleToggleFlag = async (flag: FeatureFlagRow) => {
    const res = await fetch("/api/admin/control-center/operations/flags", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: flag.key, enabled: !flag.enabled }),
    })
    const data = await res.json()
    if (res.ok && data?.success) {
      setFlags(data.flags || [])
      toast({
        title: `${flag.key}: ${!flag.enabled ? "ĐÃ BẬT" : "ĐÃ TẮT"}`,
      })
    }
  }

  const handlePruneRetention = async () => {
    setPruning(true)
    try {
      const res = await fetch("/api/admin/control-center/operations/flags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "prune_retention" }),
      })
      const data = await res.json()
      if (res.ok && data?.success) {
        toast({
          title: "Đã dọn dữ liệu hết hạn trên analytics.db",
          description: `Xóa ${data.result?.deletedEvents ?? 0} events, ${data.result?.deletedVisitors ?? 0} visitors cũ.`,
        })
        void loadOverview()
      }
    } finally {
      setPruning(false)
    }
  }

  const navItems: Array<{ key: SectionKey; href: string; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: "overview", href: "/admin/control-center", label: "Tổng quan", icon: Activity },
    { key: "visitors", href: "/admin/control-center/visitors", label: "Quản lý truy cập", icon: Users },
    { key: "security", href: "/admin/control-center/security", label: "Trung tâm bảo mật", icon: Shield },
    { key: "operations", href: "/admin/control-center/operations", label: "Vận hành hệ thống", icon: Server },
  ]

  return (
    <div className="space-y-5">
      {/* Header + 4-Module Top Navigation */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-border/60 pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border border-[#526B50]/50 bg-[#526B50]/15 text-[#A7C4A4] mb-1">
            <Shield className="size-3" />
            <span>CapyGo Control Center · Dual-SQLite Isolated</span>
          </div>
          <h1 className="font-heading font-bold text-xl sm:text-2xl text-foreground">
            Trung Tâm Điều Khiển &amp; Bảo Mật
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {navItems.map((item) => {
            const Icon = item.icon
            const isActive = activeSection === item.key
            return (
              <Link
                key={item.key}
                href={item.href}
                className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border text-xs font-semibold transition-colors ${
                  isActive
                    ? "border-[#BB946E]/60 bg-[#BB946E]/15 text-[#EAB067]"
                    : "border-border bg-card/70 text-muted-foreground hover:text-foreground hover:bg-secondary/50"
                }`}
              >
                <Icon className="size-3.5" />
                <span>{item.label}</span>
              </Link>
            )
          })}
        </div>
      </div>

      {/* SECTION 1: OVERVIEW */}
      {activeSection === "overview" && (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <p className="text-xs text-muted-foreground">
              Tự động làm mới mỗi 5 giây khi đang mở tab · Dữ liệu thực từ <code className="text-foreground">analytics.db</code> &amp; <code className="text-foreground">store.db</code>
            </p>
            <Button variant="outline" size="sm" onClick={() => void loadOverview()} disabled={loadingOverview} className="gap-1.5 h-8 text-xs">
              <RefreshCw className={`size-3.5 ${loadingOverview ? "animate-spin" : ""}`} />
              Làm mới
            </Button>
          </div>

          {/* KPI Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              { label: "Đang online (5p)", value: overview?.kpis.activeVisitors5m ?? 0, accent: "text-emerald-400" },
              { label: "Khách 24h (ước tính)", value: overview?.kpis.visitors24h ?? 0, accent: "text-sky-300" },
              { label: "Lượt xem trang 24h", value: overview?.kpis.pageViews24h ?? 0, accent: "text-[#EAB067]" },
              { label: "Sự kiện bảo mật 24h", value: overview?.kpis.securityEvents24h ?? 0, accent: "text-amber-300" },
              { label: "Security Rules bật", value: overview?.kpis.activeSecurityRules ?? 0, accent: "text-foreground" },
            ].map((k) => (
              <div key={k.label} className="rounded-xl border border-border/70 bg-card/80 p-4">
                <div className="text-[11px] text-muted-foreground">{k.label}</div>
                <div className={`text-2xl font-bold font-mono mt-1 ${k.accent}`}>{k.value}</div>
              </div>
            ))}
          </div>

          {/* Health Strip */}
          {overview?.health && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="rounded-xl border border-border/70 bg-card/70 p-3.5 space-y-1">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="flex items-center gap-1.5"><Database className="size-3.5 text-emerald-400" /> store.db (Core)</span>
                  <span className="text-[10px] uppercase px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300">
                    {overview.health.storeDb.status}
                  </span>
                </div>
                <div className="text-[11px] text-muted-foreground font-mono">
                  Ping: {overview.health.storeDb.latencyMs ?? "—"}ms · Size: {fmtBytes(overview.health.storeDb.sizeBytes)}
                </div>
              </div>

              <div className="rounded-xl border border-border/70 bg-card/70 p-3.5 space-y-1">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="flex items-center gap-1.5"><Database className="size-3.5 text-[#EAB067]" /> analytics.db (Cô lập)</span>
                  <span className={`text-[10px] uppercase px-2 py-0.5 rounded-full ${overview.health.analyticsDb.status === "healthy" ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"}`}>
                    {overview.health.analyticsDb.status}
                  </span>
                </div>
                <div className="text-[11px] text-muted-foreground font-mono">
                  Ping: {overview.health.analyticsDb.latencyMs ?? "—"}ms · DB: {fmtBytes(overview.health.analyticsDb.sizeBytes)} · WAL: {fmtBytes(overview.health.analyticsDb.walSizeBytes)}
                </div>
              </div>

              <div className="rounded-xl border border-border/70 bg-card/70 p-3.5 space-y-1">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="flex items-center gap-1.5"><Server className="size-3.5 text-sky-400" /> Host Runtime</span>
                  <span className="text-[10px] font-mono text-muted-foreground">{overview.health.host.nodeVersion}</span>
                </div>
                <div className="text-[11px] text-muted-foreground font-mono">
                  RAM: {overview.health.host.memoryUsedPct ?? "—"}% ({overview.health.host.memoryFreeMb}MB trống) · Load: {overview.health.host.loadAvg1m ?? "—"}
                </div>
              </div>

              <div className="rounded-xl border border-border/70 bg-card/70 p-3.5 space-y-1">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="flex items-center gap-1.5"><Activity className="size-3.5 text-amber-400" /> Muse Worker</span>
                  <span className={`text-[10px] uppercase px-2 py-0.5 rounded-full ${overview.health.museWorker.status === "healthy" ? "bg-emerald-500/15 text-emerald-300" : "bg-zinc-500/20 text-zinc-300"}`}>
                    {overview.health.museWorker.status}
                  </span>
                </div>
                <div className="text-[11px] text-muted-foreground font-mono truncate">
                  {overview.health.museWorker.workerName || "Chưa có heartbeat"}
                </div>
              </div>
            </div>
          )}

          {/* Top Routes + Countries + Real-time Activity */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 rounded-xl border border-border/70 bg-card/80 p-4 space-y-4">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">
                  Trang truy cập nhiều nhất (24h)
                </h3>
                {overview?.topRoutes?.length ? (
                  <div className="space-y-1.5">
                    {overview.topRoutes.map((r) => (
                      <div key={r.route} className="flex items-center justify-between text-xs bg-background/50 px-2.5 py-1.5 rounded-lg">
                        <span className="font-mono truncate">{r.route}</span>
                        <span className="font-mono font-bold text-[#EAB067]">{r.count}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">Chưa có dữ liệu truy cập trong 24h qua.</p>
                )}
              </div>

              <div className="pt-2 border-t border-border/50">
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">
                  Phân bổ Quốc gia / Thiết bị (24h)
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {(overview?.topCountries || []).map((c) => (
                    <span key={c.country} className="text-[11px] font-mono px-2 py-1 rounded-md border border-border bg-background/60">
                      {c.country}: <strong>{c.count}</strong>
                    </span>
                  ))}
                  {(overview?.deviceBreakdown || []).map((d) => (
                    <span key={d.deviceType} className="text-[11px] font-mono px-2 py-1 rounded-md border border-[#526B50]/40 bg-[#526B50]/10 text-[#A7C4A4]">
                      {d.deviceType}: <strong>{d.count}</strong>
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 rounded-xl border border-border/70 bg-card/80 p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Hoạt động gần thời gian thực (25 sự kiện gần nhất)
              </h3>
              <div className="max-h-[340px] overflow-y-auto divide-y divide-border/40 text-xs">
                {overview?.recentActivity?.length ? (
                  overview.recentActivity.map((ev) => (
                    <div key={ev.id} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono text-[#EAB067] mr-2">{ev.routeTemplate}</span>
                        <span className="text-[11px] text-muted-foreground">
                          {ev.ip} {ev.referrerHost ? `· từ ${ev.referrerHost}` : ""}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-muted-foreground shrink-0">
                        {fmtTime(ev.createdAt)}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-muted-foreground py-6 text-center">
                    Chưa có sự kiện truy cập nào được ghi nhận. Mở trang chủ storefront để thấy dữ liệu thực đổ về.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: VISITORS */}
      {activeSection === "visitors" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-border/70 bg-card/80 p-4 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={visitorQuery}
                onChange={(e) => {
                  setVisitorQuery(e.target.value)
                  setVisitorPage(1)
                }}
                placeholder="Tìm theo IP, Visitor ID, thành phố, ISP..."
                className="pl-8 h-9 text-xs"
              />
            </div>

            <select
              value={visitorDevice}
              onChange={(e) => {
                setVisitorDevice(e.target.value)
                setVisitorPage(1)
              }}
              className="h-9 px-2.5 rounded-md border border-border bg-background text-xs"
            >
              <option value="">Tất cả thiết bị</option>
              <option value="desktop">Desktop</option>
              <option value="mobile">Mobile</option>
              <option value="tablet">Tablet</option>
            </select>

            <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer px-2">
              <input
                type="checkbox"
                checked={visitorOnlineOnly}
                onChange={(e) => {
                  setVisitorOnlineOnly(e.target.checked)
                  setVisitorPage(1)
                }}
                className="accent-emerald-500"
              />
              Đang online
            </label>

            <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer px-2">
              <input
                type="checkbox"
                checked={visitorHideBots}
                onChange={(e) => {
                  setVisitorHideBots(e.target.checked)
                  setVisitorPage(1)
                }}
                className="accent-emerald-500"
              />
              Ẩn Bot
            </label>

            <Button size="sm" variant="outline" onClick={() => void loadVisitors()} disabled={loadingVisitors} className="h-9 gap-1.5 text-xs">
              <RefreshCw className={`size-3.5 ${loadingVisitors ? "animate-spin" : ""}`} />
              Tải lại
            </Button>
          </div>

          <div className="rounded-xl border border-border/70 bg-card/80 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-border/70 bg-secondary/30 text-muted-foreground">
                <tr>
                  <th className="px-3 py-2.5">Trạng thái &amp; IP</th>
                  <th className="px-3 py-2.5">Vùng (ước tính) / ISP</th>
                  <th className="px-3 py-2.5">Thiết bị / OS / Trình duyệt</th>
                  <th className="px-3 py-2.5">Phiên / Lượt xem</th>
                  <th className="px-3 py-2.5">Hoạt động gần nhất</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {visitors.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">
                      {loadingVisitors ? "Đang tải..." : "Không có khách truy cập nào khớp bộ lọc."}
                    </td>
                  </tr>
                ) : (
                  visitors.map((v) => (
                    <tr
                      key={v.id}
                      onClick={() => void openVisitorDrawer(v.id)}
                      className="hover:bg-secondary/30 cursor-pointer transition-colors"
                    >
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <span
                            className={`size-2 rounded-full ${v.isOnline ? "bg-emerald-400 animate-pulse" : "bg-zinc-500"}`}
                          />
                          <span className="font-mono font-semibold text-foreground">{v.lastIp}</span>
                          {v.isReturning && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300">
                              Quay lại
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] font-mono text-muted-foreground mt-0.5">
                          {v.id.slice(0, 16)}…
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <Globe className="size-3 text-muted-foreground" />
                          <span>
                            {v.lastCountry || "—"}
                            {v.lastCity ? ` · ${v.lastCity}` : ""}
                          </span>
                        </div>
                        {v.lastIsp && <div className="text-[10.5px] text-muted-foreground">{v.lastIsp}</div>}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          {v.lastDeviceType === "mobile" ? (
                            <Smartphone className="size-3 text-amber-300" />
                          ) : (
                            <Monitor className="size-3 text-sky-300" />
                          )}
                          <span>
                            {v.lastOs} · {v.lastBrowser}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono">
                        {v.totalSessions} phiên / {v.totalPageViews} xem
                      </td>
                      <td className="px-3 py-2.5 font-mono text-muted-foreground">
                        {fmtTime(v.lastSeenAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Tổng: {visitorTotal} khách ẩn danh</span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={visitorPage <= 1}
                onClick={() => setVisitorPage((p) => Math.max(1, p - 1))}
              >
                Trang trước
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={visitorPage * 25 >= visitorTotal}
                onClick={() => setVisitorPage((p) => p + 1)}
              >
                Trang sau
              </Button>
            </div>
          </div>

          {/* Visitor Detail Drawer */}
          {selectedVisitorId && (
            <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
              <div className="w-full max-w-lg bg-[#10191E] border-l border-border h-full overflow-y-auto p-5 space-y-4 shadow-2xl">
                <div className="flex items-center justify-between border-b border-border/60 pb-3">
                  <div>
                    <h3 className="font-bold text-sm text-foreground">Chi tiết khách truy cập</h3>
                    <p className="text-[11px] font-mono text-muted-foreground">{selectedVisitorId}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedVisitorId(null)}
                    className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground"
                  >
                    <X className="size-4" />
                  </button>
                </div>

                {loadingDetail ? (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground py-8 justify-center">
                    <Loader2 className="size-4 animate-spin" /> Đang tải hồ sơ phiên...
                  </div>
                ) : visitorDetail ? (
                  <div className="space-y-4 text-xs">
                    {(() => {
                      const v = visitorDetail.visitor as Record<string, unknown>
                      const ipP = visitorDetail.ipProfile as Record<string, unknown> | null
                      const evs = (visitorDetail.events as Array<Record<string, unknown>>) || []
                      const sess = (visitorDetail.sessions as Array<Record<string, unknown>>) || []
                      return (
                        <>
                          <div className="grid grid-cols-2 gap-2.5 p-3 rounded-xl border border-border bg-card/60">
                            <div>
                              <span className="text-muted-foreground block text-[10.5px]">IP gần nhất</span>
                              <span className="font-mono font-bold">{String(v.lastIp || "—")}</span>
                            </div>
                            <div>
                              <span className="text-muted-foreground block text-[10.5px]">Risk Score (Time-Decay)</span>
                              <span className="font-mono font-bold text-amber-300">
                                {ipP ? `${ipP.decayedRiskScore}/100` : "0/100"}
                              </span>
                            </div>
                            <div>
                              <span className="text-muted-foreground block text-[10.5px]">Vị trí ước tính</span>
                              <span>
                                {String(v.lastCountry || "—")} {v.lastCity ? `· ${v.lastCity}` : ""}
                              </span>
                            </div>
                            <div>
                              <span className="text-muted-foreground block text-[10.5px]">Thiết bị</span>
                              <span>
                                {String(v.lastOs || "—")} · {String(v.lastBrowser || "—")}
                              </span>
                            </div>
                          </div>

                          <div>
                            <h4 className="font-semibold text-muted-foreground uppercase text-[11px] mb-2">
                              Phiên hoạt động ({sess.length})
                            </h4>
                            <div className="space-y-1.5">
                              {sess.map((s) => (
                                <div key={String(s.id)} className="p-2.5 rounded-lg border border-border/60 bg-background/50 space-y-0.5">
                                  <div className="flex justify-between font-mono text-[11px]">
                                    <span className="text-[#EAB067]">{String(s.entryRoute)} → {String(s.exitRoute)}</span>
                                    <span>{Number(s.pageViews || 0)} trang</span>
                                  </div>
                                  <div className="text-[10.5px] text-muted-foreground">
                                    IP: {String(s.ipLast)} {Number(s.ipChangeCount || 0) > 0 ? `(đổi IP ${s.ipChangeCount} lần)` : ""} · {fmtTime(String(s.startedAt))}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>

                          <div>
                            <h4 className="font-semibold text-muted-foreground uppercase text-[11px] mb-2">
                              Lịch sử trang gần đây ({evs.length})
                            </h4>
                            <div className="space-y-1 max-h-60 overflow-y-auto">
                              {evs.map((e) => (
                                <div key={String(e.id)} className="flex justify-between text-[11px] py-1 border-b border-border/30">
                                  <span className="font-mono">{String(e.routeTemplate)}</span>
                                  <span className="font-mono text-muted-foreground">{fmtTime(String(e.createdAt))}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        </>
                      )
                    })()}
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: SECURITY CENTER */}
      {activeSection === "security" && (
        <div className="space-y-4">
          {emergencyBypass && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200 flex items-center gap-2">
              <AlertTriangle className="size-4 shrink-0" />
              <span>CẢNH BÁO: Biến môi trường <code>CC_SECURITY_EMERGENCY_BYPASS=1</code> đang bật — toàn bộ Custom IP Rules đang tạm bỏ qua.</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-b border-border/60 pb-2">
            {(
              [
                { id: "events", label: `Sự kiện & Risk (${secEvents.length})` },
                { id: "rules", label: `IP Rules & Dry-run (${rules.length})` },
                { id: "sessions", label: `Phiên Admin (${adminSessions.filter((s) => s.isActive).length})` },
                { id: "audit", label: `Audit Logs (${auditLogs.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSecurityTab(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  securityTab === t.id
                    ? "bg-[#526B50]/25 text-[#A7C4A4] border border-[#526B50]/50"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {securityTab === "events" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 rounded-xl border border-border/70 bg-card/80 p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  IP Risk Profiles (Suy giảm 50% / 6h)
                </h3>
                {highRiskIps.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Chưa có IP nào phát sinh điểm rủi ro.</p>
                ) : (
                  <div className="space-y-2">
                    {highRiskIps.map((item) => (
                      <div key={item.ip} className="p-2.5 rounded-lg border border-border/60 bg-background/50 flex items-center justify-between text-xs">
                        <div>
                          <div className="font-mono font-bold">{item.ip}</div>
                          <div className="text-[10.5px] text-muted-foreground">
                            {item.securityEventCount} sự kiện · {item.country || "—"}
                          </div>
                        </div>
                        <span
                          className={`font-mono font-bold px-2 py-0.5 rounded-full text-[11px] ${
                            item.riskScore >= 50
                              ? "bg-rose-500/15 text-rose-300"
                              : item.riskScore >= 25
                              ? "bg-amber-500/15 text-amber-300"
                              : "bg-emerald-500/15 text-emerald-300"
                          }`}
                        >
                          {item.riskScore}/100 ({item.riskLevel})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-7 rounded-xl border border-border/70 bg-card/80 p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Timeline Sự Kiện Bảo Mật
                </h3>
                <div className="space-y-2 max-h-[420px] overflow-y-auto">
                  {secEvents.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-6 text-center">
                      Chưa có sự kiện bảo mật nào được ghi nhận.
                    </p>
                  ) : (
                    secEvents.map((ev) => (
                      <div key={ev.id} className="p-3 rounded-lg border border-border/60 bg-background/50 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-amber-300 flex items-center gap-1.5">
                            <ShieldAlert className="size-3.5" />
                            {ev.category} · {ev.ip}
                          </span>
                          <span className="text-[10.5px] font-mono text-muted-foreground">{fmtTime(ev.createdAt)}</span>
                        </div>
                        <p className="text-muted-foreground">{ev.summary}</p>
                        {ev.reasons.length > 0 && (
                          <div className="text-[11px] text-foreground/80">Lý do: {ev.reasons.join("; ")}</div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {securityTab === "rules" && (
            <div className="space-y-4">
              <form onSubmit={handleCreateRule} className="rounded-xl border border-border/70 bg-card/80 p-4 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                    Thêm Quy Tắc Bảo Mật (Có Self-Lockout Guard)
                  </h3>
                  <span className="text-[11px] font-mono text-muted-foreground">
                    IP Admin hiện tại: <strong className="text-emerald-300">{currentAdminIp || "—"}</strong>
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <select
                    value={ruleType}
                    onChange={(e) => setRuleType(e.target.value)}
                    className="sm:col-span-3 h-9 px-2.5 rounded-md border border-border bg-background text-xs"
                  >
                    <option value="temp_ban">Temporary Ban (Có hạn)</option>
                    <option value="block_ip">IP / CIDR Blocklist</option>
                    <option value="allow_ip">IP / CIDR Allowlist</option>
                    <option value="country_rule">Country Rule (VD: RU)</option>
                    <option value="log_only">Log-only (Chỉ theo dõi)</option>
                  </select>
                  <Input
                    value={ruleTarget}
                    onChange={(e) => setRuleTarget(e.target.value)}
                    placeholder="IPv4, IPv6, CIDR (vd 1.2.3.0/24) hoặc mã QG"
                    className="sm:col-span-4 h-9 text-xs font-mono"
                  />
                  <select
                    value={ruleScope}
                    onChange={(e) => setRuleScope(e.target.value)}
                    className="sm:col-span-2 h-9 px-2.5 rounded-md border border-border bg-background text-xs"
                  >
                    <option value="all">Toàn hệ thống</option>
                    <option value="storefront">Storefront</option>
                    <option value="api">API</option>
                    <option value="lookup">Order Lookup</option>
                    <option value="admin">Admin</option>
                  </select>
                  {ruleType === "temp_ban" && (
                    <Input
                      type="number"
                      min={5}
                      max={10080}
                      value={ruleExpireMin}
                      onChange={(e) => setRuleExpireMin(e.target.value)}
                      placeholder="Phút"
                      className="sm:col-span-3 h-9 text-xs"
                    />
                  )}
                  <Input
                    value={ruleReason}
                    onChange={(e) => setRuleReason(e.target.value)}
                    placeholder="Lý do áp dụng quy tắc (bắt buộc cho Audit Log)..."
                    className="sm:col-span-7 h-9 text-xs"
                  />
                  <label className="sm:col-span-3 inline-flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ruleDryRun}
                      onChange={(e) => setRuleDryRun(e.target.checked)}
                      className="accent-amber-500"
                    />
                    Chạy thử (Dry-run)
                  </label>
                  <Button type="submit" disabled={savingRule} size="sm" className="sm:col-span-2 h-9">
                    {savingRule ? <Loader2 className="size-3.5 animate-spin" /> : "Lưu rule"}
                  </Button>
                </div>
              </form>

              <div className="rounded-xl border border-border/70 bg-card/80 overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-border/70 bg-secondary/30 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Loại &amp; Target</th>
                      <th className="px-3 py-2">Phạm vi</th>
                      <th className="px-3 py-2">Chế độ</th>
                      <th className="px-3 py-2">Lý do / Hết hạn</th>
                      <th className="px-3 py-2 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {rules.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                          Chưa có quy tắc nào.
                        </td>
                      </tr>
                    ) : (
                      rules.map((r) => (
                        <tr key={r.id}>
                          <td className="px-3 py-2.5">
                            <span className="font-mono font-bold">{r.target}</span>
                            <div className="text-[10.5px] text-muted-foreground">{r.ruleType} · v{r.version}</div>
                          </td>
                          <td className="px-3 py-2.5 font-mono">{r.scope}</td>
                          <td className="px-3 py-2.5">
                            <span className={`text-[10.5px] px-2 py-0.5 rounded-full ${r.dryRun ? "bg-amber-500/15 text-amber-300" : "bg-rose-500/15 text-rose-300"}`}>
                              {r.dryRun ? "Dry-run" : "Enforce"}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <div>{r.reason}</div>
                            {r.expiresAt && <div className="text-[10.5px] text-muted-foreground">Hết hạn: {fmtTime(r.expiresAt)}</div>}
                          </td>
                          <td className="px-3 py-2.5 text-right space-x-1.5">
                            <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => void handleToggleRule(r, { dryRun: !r.dryRun })}>
                              {r.dryRun ? "Bật Enforce" : "Chuyển Dry-run"}
                            </Button>
                            <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => void handleToggleRule(r, { isActive: !r.isActive })}>
                              {r.isActive ? "Tắt" : "Bật lại"}
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {securityTab === "sessions" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-muted-foreground">
                  Quản lý phiên đăng nhập Admin (chỉ lưu mã băm SHA-256 của <code>jti</code>, không lưu raw JWT).
                </p>
                <Button size="sm" variant="destructive" onClick={() => void handleRevokeSession("others")} className="h-8 text-xs gap-1.5">
                  <Lock className="size-3.5" /> Thu hồi tất cả phiên khác
                </Button>
              </div>
              <div className="rounded-xl border border-border/70 bg-card/80 overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-border/70 bg-secondary/30 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Tài khoản &amp; IP</th>
                      <th className="px-3 py-2">Thiết bị</th>
                      <th className="px-3 py-2">Hoạt động cuối</th>
                      <th className="px-3 py-2">Trạng thái</th>
                      <th className="px-3 py-2 text-right">Hành động</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {adminSessions.map((s) => (
                      <tr key={s.id}>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold flex items-center gap-1.5">
                            <KeyRound className="size-3 text-amber-300" />
                            <span>{s.username}</span>
                            {s.isCurrent && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                                Phiên hiện tại
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] font-mono text-muted-foreground">{s.ip}</div>
                        </td>
                        <td className="px-3 py-2.5">{s.deviceSummary || "—"}</td>
                        <td className="px-3 py-2.5 font-mono text-muted-foreground">{fmtTime(s.lastActivityAt)}</td>
                        <td className="px-3 py-2.5">
                          {s.isActive ? (
                            <span className="text-emerald-300">Đang hoạt động</span>
                          ) : (
                            <span className="text-muted-foreground">Đã thu hồi / Hết hạn</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {s.isActive && !s.isCurrent && (
                            <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => void handleRevokeSession("single", s.id)}>
                              Thu hồi
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {securityTab === "audit" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-muted-foreground">
                  Nhật ký quản trị Append-only có chuỗi băm <strong>SHA-256 Hash Chaining</strong>.
                </div>
                <Button size="sm" variant="outline" onClick={handleVerifyAuditChain} disabled={verifyingChain} className="h-8 text-xs gap-1.5">
                  {verifyingChain ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5 text-emerald-400" />}
                  Kiểm chứng toàn vẹn chuỗi SHA-256
                </Button>
              </div>

              {auditIntegrity && (
                <div
                  className={`p-3 rounded-xl border text-xs ${
                    auditIntegrity.valid
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                      : "border-rose-500/40 bg-rose-500/10 text-rose-200"
                  }`}
                >
                  {auditIntegrity.valid
                    ? `✓ Hợp lệ 100% — Đã kiểm chứng ${auditIntegrity.checkedCount} bản ghi liên tiếp (seq mới nhất: #${auditIntegrity.latestSeq}).`
                    : `⚠ Phát hiện đứt/sai lệch chuỗi hash tại seq #${auditIntegrity.brokenAtSeq}!`}
                </div>
              )}

              <div className="rounded-xl border border-border/70 bg-card/80 overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-border/70 bg-secondary/30 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">#Seq</th>
                      <th className="px-3 py-2">Actor / IP</th>
                      <th className="px-3 py-2">Hành động &amp; Tài nguyên</th>
                      <th className="px-3 py-2">Kết quả</th>
                      <th className="px-3 py-2">SHA-256 Hash</th>
                      <th className="px-3 py-2">Thời gian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {auditLogs.map((a) => (
                      <tr key={a.id}>
                        <td className="px-3 py-2 font-mono text-muted-foreground">#{a.seq}</td>
                        <td className="px-3 py-2">
                          <div className="font-semibold">{a.actor}</div>
                          <div className="text-[10.5px] font-mono text-muted-foreground">{a.sourceIp}</div>
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-mono text-[#EAB067]">{a.action}</div>
                          <div className="text-[10.5px] text-muted-foreground">{a.resourceType}: {a.resourceId}</div>
                        </td>
                        <td className="px-3 py-2">
                          <span className={a.result === "success" ? "text-emerald-300" : "text-rose-300"}>
                            {a.result}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono text-[10.5px] text-muted-foreground">
                          {a.entryHash.slice(0, 14)}…
                        </td>
                        <td className="px-3 py-2 font-mono text-muted-foreground">{fmtTime(a.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 4: OPERATIONS & FEATURE FLAGS */}
      {activeSection === "operations" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              Bật/tắt độc lập từng module Control Center (các cơ chế xác thực, phân quyền &amp; thanh toán luôn được bảo vệ, không thể tắt qua flag).
            </p>
            <Button size="sm" variant="outline" onClick={handlePruneRetention} disabled={pruning} className="h-8 text-xs gap-1.5">
              {pruning ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
              Dọn log hết hạn (analytics.db)
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {flags.map((f) => (
              <div key={f.key} className="rounded-xl border border-border/70 bg-card/80 p-4 flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <code className="text-xs font-bold text-foreground">{f.key}</code>
                    <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-secondary text-muted-foreground">
                      {f.category}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-muted-foreground">{f.description}</p>
                  {f.updatedBy && (
                    <div className="text-[10px] text-muted-foreground">
                      Cập nhật bởi {f.updatedBy} · {fmtTime(f.updatedAt)}
                    </div>
                  )}
                </div>
                <Button
                  size="sm"
                  variant={f.enabled ? "default" : "outline"}
                  onClick={() => void handleToggleFlag(f)}
                  className={`h-8 text-xs shrink-0 ${f.enabled ? "bg-[#526B50] hover:bg-[#526B50]/90 text-white" : ""}`}
                >
                  {f.enabled ? "Đang BẬT" : "Đang TẮT"}
                </Button>
              </div>
            ))}
          </div>

          {overview?.health?.telemetryBuffer && (
            <div className="rounded-xl border border-border/70 bg-card/80 p-4 space-y-1.5 text-xs">
              <div className="font-bold text-foreground">Telemetry Bounded Buffer (Backpressure Monitor)</div>
              <div className="font-mono text-muted-foreground">
                Queue: {overview.health.telemetryBuffer.queueLength}/{overview.health.telemetryBuffer.maxQueueSize} · Flushed Batches: {overview.health.telemetryBuffer.flushedBatches} · Total Flushed: {overview.health.telemetryBuffer.totalFlushedEvents} · Dropped: {overview.health.telemetryBuffer.droppedEvents}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
