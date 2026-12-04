import os from "node:os"
import fs from "node:fs"
import path from "node:path"
import { NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { getMuseWorkerStatus } from "@/lib/muse-reg-job"
import { requireControlCenterAuth } from "@/lib/control-center/permissions"
import { getAnalyticsDb, getAnalyticsDbHealth } from "@/lib/control-center/analytics-db"
import { flushTelemetryQueue, getTelemetryBufferStats } from "@/lib/control-center/telemetry-buffer"
import { getAllFeatureFlags } from "@/lib/control-center/feature-flags"
import { listSecurityRules } from "@/lib/control-center/security-engine"

export const dynamic = "force-dynamic"

function getStoreDbSizeBytes(): number | null {
  try {
    const dbUrl = process.env.DATABASE_URL || ""
    if (!dbUrl.startsWith("file:")) return null
    const rawPath = dbUrl.slice(5).split("?")[0]
    const resolved = path.isAbsolute(rawPath)
      ? rawPath
      : path.resolve(process.cwd(), "prisma", rawPath)
    return fs.existsSync(resolved) ? fs.statSync(resolved).size : null
  } catch {
    return null
  }
}

export async function GET(req: Request) {
  const auth = await requireControlCenterAuth(req, "analytics.view")
  if (!auth.authorized) return auth.response

  // Flush pending RAM telemetry so admin sees fresh data immediately
  flushTelemetryQueue()

  const now = Date.now()
  const cutoff5m = new Date(now - 5 * 60 * 1000).toISOString()
  const cutoff24h = new Date(now - 24 * 60 * 60 * 1000).toISOString()

  // 1. Store DB ping latency
  let storeDbLatencyMs: number | null = null
  let storeDbHealthy = false
  const t0 = Date.now()
  try {
    await prisma.$queryRawUnsafe("SELECT 1 AS ok")
    storeDbLatencyMs = Date.now() - t0
    storeDbHealthy = true
  } catch {
    storeDbHealthy = false
  }

  const [workerStatus, flags, activeRules] = await Promise.all([
    getMuseWorkerStatus(),
    getAllFeatureFlags(),
    listSecurityRules(true),
  ])

  const analyticsHealth = getAnalyticsDbHealth()
  const db = getAnalyticsDb()

  let activeVisitors5m = 0
  let visitors24h = 0
  let pageViews24h = 0
  let securityEvents24h = 0
  let topCountries: Array<{ country: string; count: number }> = []
  let topRoutes: Array<{ route: string; count: number }> = []
  let deviceBreakdown: Array<{ deviceType: string; count: number }> = []
  let recentActivity: Array<Record<string, unknown>> = []

  if (db) {
    try {
      activeVisitors5m = Number(
        (db.prepare(`SELECT COUNT(*) AS cnt FROM "CC_Visitor" WHERE "lastSeenAt" >= ? AND "isBot" = 0`).get(cutoff5m) as { cnt?: number })?.cnt || 0
      )
      visitors24h = Number(
        (db.prepare(`SELECT COUNT(*) AS cnt FROM "CC_Visitor" WHERE "lastSeenAt" >= ? AND "isBot" = 0`).get(cutoff24h) as { cnt?: number })?.cnt || 0
      )
      pageViews24h = Number(
        (db.prepare(`SELECT COUNT(*) AS cnt FROM "CC_VisitEvent" WHERE "createdAt" >= ?`).get(cutoff24h) as { cnt?: number })?.cnt || 0
      )
      securityEvents24h = Number(
        (db.prepare(`SELECT COUNT(*) AS cnt FROM "CC_SecurityEvent" WHERE "createdAt" >= ?`).get(cutoff24h) as { cnt?: number })?.cnt || 0
      )
      topCountries = (
        db
          .prepare(
            `SELECT COALESCE("lastCountry", 'UNKNOWN') AS country, COUNT(*) AS cnt
             FROM "CC_Visitor"
             WHERE "lastSeenAt" >= ? AND "isBot" = 0
             GROUP BY COALESCE("lastCountry", 'UNKNOWN')
             ORDER BY cnt DESC
             LIMIT 6`
          )
          .all(cutoff24h) as Array<{ country: string; cnt: number }>
      ).map((r) => ({ country: r.country, count: Number(r.cnt) }))

      topRoutes = (
        db
          .prepare(
            `SELECT "routeTemplate" AS route, COUNT(*) AS cnt
             FROM "CC_VisitEvent"
             WHERE "createdAt" >= ?
             GROUP BY "routeTemplate"
             ORDER BY cnt DESC
             LIMIT 8`
          )
          .all(cutoff24h) as Array<{ route: string; cnt: number }>
      ).map((r) => ({ route: r.route, count: Number(r.cnt) }))

      deviceBreakdown = (
        db
          .prepare(
            `SELECT COALESCE("lastDeviceType", 'unknown') AS deviceType, COUNT(*) AS cnt
             FROM "CC_Visitor"
             WHERE "lastSeenAt" >= ?
             GROUP BY COALESCE("lastDeviceType", 'unknown')
             ORDER BY cnt DESC`
          )
          .all(cutoff24h) as Array<{ deviceType: string; cnt: number }>
      ).map((r) => ({ deviceType: r.deviceType, count: Number(r.cnt) }))

      recentActivity = db
        .prepare(
          `SELECT "id", "visitorId", "ip", "eventType", "routeTemplate", "referrerHost", "createdAt"
           FROM "CC_VisitEvent"
           ORDER BY "createdAt" DESC
           LIMIT 25`
        )
        .all()
    } catch (err) {
      console.warn("[ControlCenter Overview Query Error]:", err)
    }
  }

  // Real host metrics via Node.js os module (zero shell execution!)
  const totalMem = os.totalmem()
  const freeMem = os.freemem()
  const usedMemPct = totalMem > 0 ? Math.round(((totalMem - freeMem) / totalMem) * 1000) / 10 : null
  const loadAvg = os.loadavg()

  return NextResponse.json(
    {
      success: true,
      kpis: {
        activeVisitors5m,
        visitors24h,
        pageViews24h,
        securityEvents24h,
        activeSecurityRules: activeRules.length,
      },
      topCountries,
      topRoutes,
      deviceBreakdown,
      recentActivity,
      health: {
        storeDb: {
          status: storeDbHealthy ? "healthy" : "critical",
          latencyMs: storeDbLatencyMs,
          sizeBytes: getStoreDbSizeBytes(),
        },
        analyticsDb: {
          status: analyticsHealth.available ? "healthy" : "degraded",
          latencyMs: analyticsHealth.latencyMs,
          sizeBytes: analyticsHealth.dbSizeBytes,
          walSizeBytes: analyticsHealth.walSizeBytes,
          error: analyticsHealth.error,
        },
        museWorker: {
          status: workerStatus.online ? "healthy" : "offline",
          workerName: workerStatus.workerName,
          vpnCountry: workerStatus.vpnCountry,
          lastHeartbeatAt: workerStatus.lastHeartbeatAt,
        },
        host: {
          platform: `${os.platform()} ${os.arch()}`,
          nodeVersion: process.version,
          uptimeSec: Math.floor(process.uptime()),
          cpuCount: os.cpus().length,
          loadAvg1m: loadAvg[0] !== undefined ? Number(loadAvg[0].toFixed(2)) : null,
          memoryUsedPct: usedMemPct,
          memoryTotalMb: Math.round(totalMem / (1024 * 1024)),
          memoryFreeMb: Math.round(freeMem / (1024 * 1024)),
        },
        telemetryBuffer: getTelemetryBufferStats(),
      },
      flags,
    },
    { headers: { "Cache-Control": "private, no-store" } }
  )
}
