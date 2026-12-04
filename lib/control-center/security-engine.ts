import crypto from "node:crypto"
import { prisma } from "@/lib/db"
import { ensureControlCenterCoreTables } from "./core-db"
import { getAnalyticsDb } from "./analytics-db"
import { isFeatureEnabled } from "./feature-flags"
import { normalizeIp } from "./geoip"

export type SecurityRuleType =
  | "allow_ip"
  | "block_ip"
  | "temp_ban"
  | "country_rule"
  | "log_only"

export type SecurityRuleScope = "all" | "storefront" | "api" | "admin" | "lookup"

export interface SecurityRuleRow {
  id: string
  version: number
  ruleType: SecurityRuleType
  target: string
  scope: SecurityRuleScope
  priority: number
  dryRun: boolean
  reason: string
  createdBy: string
  expiresAt: string | null
  isActive: boolean
  hitCount: number
  createdAt: string
  updatedAt: string
}

const PROTECTED_SYSTEM_PREFIXES = [
  "/api/webhooks/sepay",
  "/api/telegram/webhook",
  "/api/worker/muse",
]

let rulesCache: { rows: SecurityRuleRow[]; fetchedAt: number } | null = null
const RULES_CACHE_TTL_MS = 5_000

export function invalidateSecurityRulesCache(): void {
  rulesCache = null
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".")
  if (parts.length !== 4) return null
  let num = 0
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return null
    const octet = Number(p)
    if (octet < 0 || octet > 255) return null
    num = (num << 8) + octet
  }
  return num >>> 0
}

export function ipMatchesTarget(rawIp: string, rawTarget: string): boolean {
  const ip = normalizeIp(rawIp).toLowerCase()
  const target = rawTarget.trim().toLowerCase()
  if (!ip || !target) return false
  if (ip === target) return true

  // IPv4 CIDR matching (e.g., 192.168.1.0/24)
  if (target.includes("/") && !ip.includes(":") && !target.includes(":")) {
    const [base, prefixStr] = target.split("/")
    const prefix = Number(prefixStr)
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false
    const ipInt = ipv4ToInt(ip)
    const baseInt = ipv4ToInt(base)
    if (ipInt === null || baseInt === null) return false
    const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0
    return (ipInt & mask) === (baseInt & mask)
  }

  // IPv6 prefix matching (e.g., 2001:db8::/32 -> prefix segment check)
  if (target.includes(":") && ip.includes(":")) {
    const base = target.split("/")[0].replace(/:+$/, "")
    return Boolean(base) && ip.startsWith(base)
  }

  return false
}

function mapRuleRow(r: Record<string, unknown>): SecurityRuleRow {
  return {
    id: String(r.id),
    version: Number(r.version || 1),
    ruleType: String(r.ruleType) as SecurityRuleType,
    target: String(r.target),
    scope: (String(r.scope || "all") as SecurityRuleScope),
    priority: Number(r.priority || 100),
    dryRun: r.dryRun === 1 || r.dryRun === true,
    reason: String(r.reason || ""),
    createdBy: String(r.createdBy || "admin"),
    expiresAt: r.expiresAt ? String(r.expiresAt) : null,
    isActive: r.isActive === 1 || r.isActive === true,
    hitCount: Number(r.hitCount || 0),
    createdAt: String(r.createdAt),
    updatedAt: String(r.updatedAt),
  }
}

export async function listSecurityRules(activeOnly = false): Promise<SecurityRuleRow[]> {
  if (activeOnly && rulesCache && Date.now() - rulesCache.fetchedAt < RULES_CACHE_TTL_MS) {
    return rulesCache.rows
  }
  await ensureControlCenterCoreTables()
  const sql = activeOnly
    ? `SELECT * FROM "CC_IpRule" WHERE "isActive" = 1 ORDER BY "priority" ASC, "createdAt" DESC`
    : `SELECT * FROM "CC_IpRule" ORDER BY "isActive" DESC, "priority" ASC, "createdAt" DESC LIMIT 200`
  const raw = (await prisma.$queryRawUnsafe(sql)) as Array<Record<string, unknown>>
  const mapped = raw.map(mapRuleRow)
  if (activeOnly) {
    const now = Date.now()
    const valid = mapped.filter((r) => !r.expiresAt || new Date(r.expiresAt).getTime() > now)
    rulesCache = { rows: valid, fetchedAt: now }
    return valid
  }
  return mapped
}

export function detectRuleConflicts(
  candidate: { ruleType: SecurityRuleType; target: string; scope: SecurityRuleScope },
  existing: SecurityRuleRow[]
): string[] {
  const conflicts: string[] = []
  const now = Date.now()
  for (const r of existing) {
    if (!r.isActive) continue
    if (r.expiresAt && new Date(r.expiresAt).getTime() <= now) continue
    const sameScope = r.scope === "all" || candidate.scope === "all" || r.scope === candidate.scope
    if (!sameScope) continue

    const targetOverlap =
      r.target.toLowerCase() === candidate.target.toLowerCase() ||
      ipMatchesTarget(candidate.target.split("/")[0], r.target) ||
      ipMatchesTarget(r.target.split("/")[0], candidate.target)

    if (targetOverlap) {
      if (r.ruleType === "allow_ip" && (candidate.ruleType === "block_ip" || candidate.ruleType === "temp_ban")) {
        conflicts.push(`Xung đột với Allowlist #${r.id.slice(-6)} (${r.target}) — Allowlist có độ ưu tiên cao hơn.`)
      } else if (r.ruleType === candidate.ruleType) {
        conflicts.push(`Trùng lặp với rule đang bật #${r.id.slice(-6)} (${r.target}, scope: ${r.scope}).`)
      }
    }
  }
  return conflicts
}

export function checkAdminSelfLockout(
  candidate: { ruleType: SecurityRuleType; target: string; scope: SecurityRuleScope; dryRun: boolean },
  adminIp: string,
  existing: SecurityRuleRow[]
): string | null {
  if (candidate.dryRun) return null
  if (candidate.ruleType !== "block_ip" && candidate.ruleType !== "temp_ban") return null
  if (candidate.scope !== "all" && candidate.scope !== "admin") return null

  const hitsAdmin = ipMatchesTarget(adminIp, candidate.target)
  if (!hitsAdmin) return null

  const adminAllowlisted = existing.some(
    (r) => r.isActive && r.ruleType === "allow_ip" && ipMatchesTarget(adminIp, r.target)
  )
  if (adminAllowlisted) return null

  return `Chặn tự khóa (Self-Lockout Guard): Quy tắc này khớp với IP hiện tại của bạn (${adminIp}). Vui lòng bật chế độ Dry-run hoặc thêm IP của bạn vào Allowlist trước.`
}

export async function createSecurityRule(input: {
  ruleType: SecurityRuleType
  target: string
  scope: SecurityRuleScope
  priority?: number
  dryRun?: boolean
  reason: string
  createdBy: string
  expiresInMinutes?: number | null
  adminIp: string
}): Promise<{ ok: true; rule: SecurityRuleRow; conflicts: string[] } | { ok: false; error: string }> {
  await ensureControlCenterCoreTables()
  const target = input.target.trim()
  if (!target || target.length > 64) {
    return { ok: false, error: "Target IP/CIDR/Country không hợp lệ." }
  }
  const existing = await listSecurityRules(true)
  const dryRun = input.dryRun !== false

  const selfLockErr = checkAdminSelfLockout(
    { ruleType: input.ruleType, target, scope: input.scope, dryRun },
    input.adminIp,
    existing
  )
  if (selfLockErr) {
    return { ok: false, error: selfLockErr }
  }

  const conflicts = detectRuleConflicts(
    { ruleType: input.ruleType, target, scope: input.scope },
    existing
  )

  const id = `rule_${crypto.randomBytes(8).toString("hex")}`
  const nowIso = new Date().toISOString()
  const expiresAt =
    input.expiresInMinutes && input.expiresInMinutes > 0
      ? new Date(Date.now() + input.expiresInMinutes * 60 * 1000).toISOString()
      : null
  const priority = Number.isFinite(Number(input.priority))
    ? Math.max(1, Math.min(1000, Math.floor(Number(input.priority))))
    : input.ruleType === "allow_ip"
    ? 10
    : 100

  await prisma.$executeRawUnsafe(
    `INSERT INTO "CC_IpRule" (
       "id", "version", "ruleType", "target", "scope", "priority",
       "dryRun", "reason", "createdBy", "expiresAt", "isActive", "hitCount", "createdAt", "updatedAt"
     ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
    id,
    input.ruleType,
    target,
    input.scope,
    priority,
    dryRun ? 1 : 0,
    input.reason.trim().slice(0, 300) || "Manual rule",
    input.createdBy,
    expiresAt,
    nowIso,
    nowIso
  )

  invalidateSecurityRulesCache()
  const created = (await listSecurityRules(false)).find((r) => r.id === id)!
  return { ok: true, rule: created, conflicts }
}

export async function toggleSecurityRule(
  ruleId: string,
  patch: { isActive?: boolean; dryRun?: boolean }
): Promise<SecurityRuleRow | null> {
  await ensureControlCenterCoreTables()
  const rows = (await prisma.$queryRawUnsafe(
    `SELECT * FROM "CC_IpRule" WHERE "id" = ? LIMIT 1`,
    ruleId
  )) as Array<Record<string, unknown>>
  if (!rows[0]) return null
  const current = mapRuleRow(rows[0])

  const nextActive = patch.isActive !== undefined ? patch.isActive : current.isActive
  const nextDryRun = patch.dryRun !== undefined ? patch.dryRun : current.dryRun
  const nowIso = new Date().toISOString()

  await prisma.$executeRawUnsafe(
    `UPDATE "CC_IpRule"
     SET "isActive" = ?, "dryRun" = ?, "version" = "version" + 1, "updatedAt" = ?
     WHERE "id" = ?`,
    nextActive ? 1 : 0,
    nextDryRun ? 1 : 0,
    nowIso,
    ruleId
  )
  invalidateSecurityRulesCache()
  const updated = (await prisma.$queryRawUnsafe(
    `SELECT * FROM "CC_IpRule" WHERE "id" = ? LIMIT 1`,
    ruleId
  )) as Array<Record<string, unknown>>
  return updated[0] ? mapRuleRow(updated[0]) : null
}

/**
 * Deterministic Security Rule evaluation:
 * 1) Emergency Bypass env -> 2) Protected webhook/worker policy -> 3) Allowlist -> 4) Block/TempBan/Country (with Dry-run)
 */
export async function evaluateSecurityRules(input: {
  ip: string
  routeTemplate: string
  country?: string | null
}): Promise<{
  action: "allow" | "block" | "log_only"
  matchedRule: SecurityRuleRow | null
  dryRun: boolean
}> {
  if (process.env.CC_SECURITY_EMERGENCY_BYPASS === "1") {
    return { action: "allow", matchedRule: null, dryRun: true }
  }

  if (PROTECTED_SYSTEM_PREFIXES.some((p) => input.routeTemplate.startsWith(p))) {
    return { action: "allow", matchedRule: null, dryRun: false }
  }

  const [rulesEnabled, globalDryRun] = await Promise.all([
    isFeatureEnabled("security_rules_enabled"),
    isFeatureEnabled("security_dry_run"),
  ])
  if (!rulesEnabled) {
    return { action: "allow", matchedRule: null, dryRun: true }
  }

  const rules = await listSecurityRules(true)
  const scopeMatches = (scope: SecurityRuleScope) => {
    if (scope === "all") return true
    if (scope === "admin") return input.routeTemplate.startsWith("/admin") || input.routeTemplate.startsWith("/api/admin")
    if (scope === "api") return input.routeTemplate.startsWith("/api/")
    if (scope === "lookup") return input.routeTemplate.startsWith("/lookup") || input.routeTemplate.startsWith("/api/orders/lookup")
    return !input.routeTemplate.startsWith("/admin") && !input.routeTemplate.startsWith("/api/admin")
  }

  // Precedence 3: Allowlist always wins over block rules (never bypasses Auth/Payment!)
  for (const r of rules) {
    if (r.ruleType === "allow_ip" && scopeMatches(r.scope) && ipMatchesTarget(input.ip, r.target)) {
      return { action: "allow", matchedRule: r, dryRun: false }
    }
  }

  // Precedence 4: Block / TempBan / Country / Log-only
  for (const r of rules) {
    if (!scopeMatches(r.scope)) continue
    const hit =
      r.ruleType === "country_rule"
        ? Boolean(input.country && input.country.toUpperCase() === r.target.toUpperCase())
        : ipMatchesTarget(input.ip, r.target)
    if (!hit) continue

    const isDryRun = globalDryRun || r.dryRun || r.ruleType === "log_only"
    return {
      action: isDryRun ? "log_only" : "block",
      matchedRule: r,
      dryRun: isDryRun,
    }
  }

  return { action: "allow", matchedRule: null, dryRun: false }
}

/**
 * Calculates time-decayed Risk Score (50% decay every 6 hours of quiet activity).
 */
export function computeDecayedRiskScore(storedScore: number, updatedAtIso: string): number {
  const elapsedHours = Math.max(0, (Date.now() - new Date(updatedAtIso).getTime()) / (60 * 60 * 1000))
  const decayed = storedScore * Math.pow(0.5, elapsedHours / 6)
  return Math.max(0, Math.min(100, Math.round(decayed)))
}

export function recordSecurityEvent(input: {
  ip: string
  visitorId?: string | null
  sessionId?: string | null
  severity: "low" | "medium" | "high" | "critical"
  category: string
  signalType?: "suspicious_signal" | "confirmed_violation"
  riskDelta?: number
  reasons?: string[]
  routeTemplate: string
  summary: string
  dryRun?: boolean
}): void {
  const db = getAnalyticsDb()
  if (!db) return
  try {
    const nowIso = new Date().toISOString()
    const id = `sec_${crypto.randomBytes(9).toString("hex")}`
    const cleanIp = normalizeIp(input.ip)
    const delta = Math.max(0, Math.min(50, Number(input.riskDelta) || 0))

    db.exec("BEGIN IMMEDIATE")
    db.prepare(
      `INSERT INTO "CC_SecurityEvent" (
         "id", "ip", "visitorId", "sessionId", "severity", "category",
         "signalType", "riskDelta", "reasonsJson", "routeTemplate", "summary", "dryRun", "createdAt"
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      cleanIp,
      input.visitorId || null,
      input.sessionId || null,
      input.severity,
      input.category,
      input.signalType || "suspicious_signal",
      delta,
      JSON.stringify(input.reasons || []),
      input.routeTemplate.slice(0, 120),
      input.summary.slice(0, 300),
      input.dryRun ? 1 : 0,
      nowIso
    )

    const existingIp = db
      .prepare(`SELECT "riskScore", "riskUpdatedAt" FROM "CC_IpProfile" WHERE "ip" = ? LIMIT 1`)
      .get(cleanIp) as { riskScore: number; riskUpdatedAt: string } | undefined

    const baseRisk = existingIp
      ? computeDecayedRiskScore(Number(existingIp.riskScore || 0), existingIp.riskUpdatedAt)
      : 0
    const nextRisk = Math.min(100, baseRisk + delta)

    db.prepare(
      `INSERT INTO "CC_IpProfile" (
         "ip", "ipVersion", "firstSeenAt", "lastSeenAt", "requestCount24h",
         "securityEventCount", "riskScore", "riskUpdatedAt"
       ) VALUES (?, ?, ?, ?, 1, 1, ?, ?)
       ON CONFLICT("ip") DO UPDATE SET
         "lastSeenAt" = excluded."lastSeenAt",
         "securityEventCount" = "CC_IpProfile"."securityEventCount" + 1,
         "riskScore" = ?,
         "riskUpdatedAt" = excluded."riskUpdatedAt"`
    ).run(cleanIp, cleanIp.includes(":") ? 6 : 4, nowIso, nowIso, nextRisk, nowIso, nextRisk)

    db.exec("COMMIT")
  } catch (err) {
    try {
      db.exec("ROLLBACK")
    } catch {}
    console.warn("[ControlCenter] recordSecurityEvent error:", err instanceof Error ? err.message : err)
  }
}
