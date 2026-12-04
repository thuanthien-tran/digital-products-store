import crypto from "node:crypto"
import { prisma } from "@/lib/db"
import { ensureControlCenterCoreTables } from "./core-db"
import { parseUserAgentSummary } from "./telemetry-buffer"

export interface AdminSessionRow {
  id: string
  username: string
  ip: string
  userAgent: string | null
  deviceSummary: string | null
  createdAt: string
  lastActivityAt: string
  expiresAt: string
  revokedAt: string | null
  revokeReason: string | null
}

const sessionStatusCache = new Map<string, { revoked: boolean; checkedAt: number; lastTouchedAt: number }>()
const STATUS_CACHE_TTL_MS = 5_000
const TOUCH_THROTTLE_MS = 5 * 60 * 1000 // Only write lastActivityAt at most once per 5 minutes

export function hashSessionJti(jti: string): string {
  return crypto.createHash("sha256").update(jti).digest("hex")
}

export async function recordAdminSession(input: {
  jti: string
  username: string
  ip: string
  userAgent: string | null
  expiresAt: Date
}): Promise<void> {
  try {
    await ensureControlCenterCoreTables()
    const hashedId = hashSessionJti(input.jti)
    const nowIso = new Date().toISOString()
    const ua = parseUserAgentSummary(input.userAgent || "")
    const deviceSummary = `${ua.deviceType} · ${ua.os} · ${ua.browser}`

    await prisma.$executeRawUnsafe(
      `INSERT INTO "CC_AdminSession" (
         "id", "username", "ip", "userAgent", "deviceSummary",
         "createdAt", "lastActivityAt", "expiresAt", "revokedAt", "revokeReason"
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)
       ON CONFLICT("id") DO UPDATE SET
         "lastActivityAt" = excluded."lastActivityAt"`,
      hashedId,
      input.username,
      input.ip,
      (input.userAgent || "").slice(0, 240) || null,
      deviceSummary,
      nowIso,
      nowIso,
      input.expiresAt.toISOString()
    )

    sessionStatusCache.set(hashedId, {
      revoked: false,
      checkedAt: Date.now(),
      lastTouchedAt: Date.now(),
    })
  } catch (err) {
    console.warn("[ControlCenter] recordAdminSession non-fatal error:", err)
  }
}

export async function isAdminSessionRevoked(jti: string): Promise<boolean> {
  const hashedId = hashSessionJti(jti)
  const now = Date.now()
  const cached = sessionStatusCache.get(hashedId)
  if (cached && now - cached.checkedAt < STATUS_CACHE_TTL_MS) {
    return cached.revoked
  }

  try {
    await ensureControlCenterCoreTables()
    const rows = (await prisma.$queryRawUnsafe(
      `SELECT "revokedAt", "expiresAt" FROM "CC_AdminSession" WHERE "id" = ? LIMIT 1`,
      hashedId
    )) as Array<{ revokedAt: string | null; expiresAt: string }>

    const row = rows[0]
    if (!row) {
      // Backward-compatible: legacy tokens issued before CC_AdminSession existed are not blocked here
      sessionStatusCache.set(hashedId, { revoked: false, checkedAt: now, lastTouchedAt: now })
      return false
    }

    const revoked = Boolean(row.revokedAt) || new Date(row.expiresAt).getTime() <= now
    const lastTouchedAt = cached?.lastTouchedAt ?? 0

    if (!revoked && now - lastTouchedAt >= TOUCH_THROTTLE_MS) {
      const nowIso = new Date(now).toISOString()
      void prisma
        .$executeRawUnsafe(
          `UPDATE "CC_AdminSession" SET "lastActivityAt" = ? WHERE "id" = ?`,
          nowIso,
          hashedId
        )
        .catch(() => {})
      sessionStatusCache.set(hashedId, { revoked: false, checkedAt: now, lastTouchedAt: now })
    } else {
      sessionStatusCache.set(hashedId, { revoked, checkedAt: now, lastTouchedAt })
    }

    return revoked
  } catch {
    return false
  }
}

export async function revokeAdminSessionById(
  hashedSessionId: string,
  reason: string
): Promise<boolean> {
  await ensureControlCenterCoreTables()
  const nowIso = new Date().toISOString()
  await prisma.$executeRawUnsafe(
    `UPDATE "CC_AdminSession" SET "revokedAt" = ?, "revokeReason" = ? WHERE "id" = ? AND "revokedAt" IS NULL`,
    nowIso,
    reason.slice(0, 200),
    hashedSessionId
  )
  sessionStatusCache.set(hashedSessionId, {
    revoked: true,
    checkedAt: Date.now(),
    lastTouchedAt: Date.now(),
  })
  return true
}

export async function revokeOtherAdminSessions(
  currentJti: string | null,
  username: string,
  reason: string
): Promise<number> {
  await ensureControlCenterCoreTables()
  const nowIso = new Date().toISOString()
  const currentHashed = currentJti ? hashSessionJti(currentJti) : ""

  const affected = await prisma.$executeRawUnsafe(
    `UPDATE "CC_AdminSession"
     SET "revokedAt" = ?, "revokeReason" = ?
     WHERE "username" = ? AND "revokedAt" IS NULL AND "id" != ?`,
    nowIso,
    reason.slice(0, 200),
    username,
    currentHashed
  )
  sessionStatusCache.clear()
  return Number(affected || 0)
}

export async function listAdminSessions(limit = 50): Promise<AdminSessionRow[]> {
  await ensureControlCenterCoreTables()
  const rows = (await prisma.$queryRawUnsafe(
    `SELECT * FROM "CC_AdminSession" ORDER BY "lastActivityAt" DESC LIMIT ?`,
    Math.max(1, Math.min(100, limit))
  )) as AdminSessionRow[]
  return rows
}
