import fs from "node:fs"
import path from "node:path"

export interface SqliteStatementLike {
  run: (...params: unknown[]) => { changes?: number | bigint; lastInsertRowid?: number | bigint }
  get: (...params: unknown[]) => Record<string, unknown> | undefined
  all: (...params: unknown[]) => Array<Record<string, unknown>>
}

export interface SqliteDbLike {
  exec: (sql: string) => void
  prepare: (sql: string) => SqliteStatementLike
  close: () => void
}

let analyticsDbInstance: SqliteDbLike | null = null
let analyticsDbInitError: string | null = null
let analyticsDbPathResolved = ""

function resolveAnalyticsDbPath(): string {
  if (process.env.ANALYTICS_DATABASE_PATH?.trim()) {
    return path.resolve(process.env.ANALYTICS_DATABASE_PATH.trim())
  }
  const dbUrl = process.env.DATABASE_URL || ""
  if (dbUrl.startsWith("file:")) {
    const rawPath = dbUrl.slice(5).split("?")[0]
    const dir = path.isAbsolute(rawPath)
      ? path.dirname(rawPath)
      : path.resolve(process.cwd(), "prisma", path.dirname(rawPath))
    return path.join(dir, "analytics.db")
  }
  return path.resolve(process.cwd(), "prisma", "analytics.db")
}

function initializeAnalyticsSchema(db: SqliteDbLike): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA synchronous = NORMAL;
    PRAGMA temp_store = MEMORY;
    PRAGMA foreign_keys = OFF;

    CREATE TABLE IF NOT EXISTS "CC_Visitor" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "firstSeenAt" TEXT NOT NULL,
      "lastSeenAt" TEXT NOT NULL,
      "totalSessions" INTEGER NOT NULL DEFAULT 1,
      "totalPageViews" INTEGER NOT NULL DEFAULT 1,
      "isReturning" INTEGER NOT NULL DEFAULT 0,
      "isBot" INTEGER NOT NULL DEFAULT 0,
      "lastIp" TEXT NOT NULL,
      "lastCountry" TEXT,
      "lastRegion" TEXT,
      "lastCity" TEXT,
      "lastIsp" TEXT,
      "lastDeviceType" TEXT,
      "lastBrowser" TEXT,
      "lastOs" TEXT,
      "linkedRole" TEXT NOT NULL DEFAULT 'guest'
    );
    CREATE INDEX IF NOT EXISTS "CC_Visitor_lastSeenAt_idx" ON "CC_Visitor"("lastSeenAt");
    CREATE INDEX IF NOT EXISTS "CC_Visitor_lastIp_idx" ON "CC_Visitor"("lastIp");
    CREATE INDEX IF NOT EXISTS "CC_Visitor_lastCountry_idx" ON "CC_Visitor"("lastCountry");

    CREATE TABLE IF NOT EXISTS "CC_Session" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "visitorId" TEXT NOT NULL,
      "startedAt" TEXT NOT NULL,
      "lastActivityAt" TEXT NOT NULL,
      "durationSec" INTEGER NOT NULL DEFAULT 0,
      "pageViews" INTEGER NOT NULL DEFAULT 1,
      "entryRoute" TEXT NOT NULL,
      "exitRoute" TEXT NOT NULL,
      "referrerHost" TEXT,
      "utmSource" TEXT,
      "utmMedium" TEXT,
      "utmCampaign" TEXT,
      "ipStart" TEXT NOT NULL,
      "ipLast" TEXT NOT NULL,
      "ipChangeCount" INTEGER NOT NULL DEFAULT 0,
      "country" TEXT,
      "region" TEXT,
      "city" TEXT,
      "deviceType" TEXT,
      "os" TEXT,
      "browser" TEXT,
      "browserVersion" TEXT,
      "viewport" TEXT,
      "language" TEXT,
      "timezone" TEXT,
      "isBot" INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS "CC_Session_visitor_idx" ON "CC_Session"("visitorId", "startedAt");
    CREATE INDEX IF NOT EXISTS "CC_Session_lastActivity_idx" ON "CC_Session"("lastActivityAt");

    CREATE TABLE IF NOT EXISTS "CC_VisitEvent" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "sessionId" TEXT NOT NULL,
      "visitorId" TEXT NOT NULL,
      "ip" TEXT NOT NULL,
      "eventType" TEXT NOT NULL,
      "routeTemplate" TEXT NOT NULL,
      "referrerHost" TEXT,
      "statusCode" INTEGER,
      "latencyMs" INTEGER,
      "metaJson" TEXT,
      "createdAt" TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS "CC_VisitEvent_createdAt_idx" ON "CC_VisitEvent"("createdAt");
    CREATE INDEX IF NOT EXISTS "CC_VisitEvent_visitor_idx" ON "CC_VisitEvent"("visitorId", "createdAt");
    CREATE INDEX IF NOT EXISTS "CC_VisitEvent_eventType_idx" ON "CC_VisitEvent"("eventType", "createdAt");

    CREATE TABLE IF NOT EXISTS "CC_IpProfile" (
      "ip" TEXT NOT NULL PRIMARY KEY,
      "ipVersion" INTEGER NOT NULL DEFAULT 4,
      "country" TEXT,
      "region" TEXT,
      "city" TEXT,
      "isp" TEXT,
      "asn" TEXT,
      "org" TEXT,
      "isHosting" INTEGER NOT NULL DEFAULT 0,
      "isVpnSignal" INTEGER NOT NULL DEFAULT 0,
      "isProxySignal" INTEGER NOT NULL DEFAULT 0,
      "isTorSignal" INTEGER NOT NULL DEFAULT 0,
      "firstSeenAt" TEXT NOT NULL,
      "lastSeenAt" TEXT NOT NULL,
      "requestCount24h" INTEGER NOT NULL DEFAULT 1,
      "securityEventCount" INTEGER NOT NULL DEFAULT 0,
      "riskScore" INTEGER NOT NULL DEFAULT 0,
      "riskUpdatedAt" TEXT NOT NULL,
      "geoUpdatedAt" TEXT
    );
    CREATE INDEX IF NOT EXISTS "CC_IpProfile_risk_idx" ON "CC_IpProfile"("riskScore", "lastSeenAt");

    CREATE TABLE IF NOT EXISTS "CC_GeoIpCache" (
      "ip" TEXT NOT NULL PRIMARY KEY,
      "source" TEXT NOT NULL,
      "country" TEXT,
      "region" TEXT,
      "city" TEXT,
      "isp" TEXT,
      "asn" TEXT,
      "org" TEXT,
      "isVpnSignal" INTEGER NOT NULL DEFAULT 0,
      "expiresAt" TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "CC_SecurityEvent" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "ip" TEXT NOT NULL,
      "visitorId" TEXT,
      "sessionId" TEXT,
      "severity" TEXT NOT NULL,
      "category" TEXT NOT NULL,
      "signalType" TEXT NOT NULL DEFAULT 'suspicious_signal',
      "riskDelta" INTEGER NOT NULL DEFAULT 0,
      "reasonsJson" TEXT,
      "routeTemplate" TEXT NOT NULL,
      "summary" TEXT NOT NULL,
      "dryRun" INTEGER NOT NULL DEFAULT 0,
      "resolved" INTEGER NOT NULL DEFAULT 0,
      "resolvedBy" TEXT,
      "createdAt" TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS "CC_SecurityEvent_createdAt_idx" ON "CC_SecurityEvent"("createdAt");
    CREATE INDEX IF NOT EXISTS "CC_SecurityEvent_ip_idx" ON "CC_SecurityEvent"("ip", "createdAt");
    CREATE INDEX IF NOT EXISTS "CC_SecurityEvent_severity_idx" ON "CC_SecurityEvent"("severity", "resolved");

    CREATE TABLE IF NOT EXISTS "CC_SystemMetric" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "metricName" TEXT NOT NULL,
      "metricValue" REAL NOT NULL,
      "unit" TEXT NOT NULL,
      "source" TEXT NOT NULL,
      "intervalSec" INTEGER NOT NULL DEFAULT 60,
      "status" TEXT NOT NULL DEFAULT 'ok',
      "errorMessage" TEXT,
      "recordedAt" TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS "CC_SystemMetric_name_idx" ON "CC_SystemMetric"("metricName", "recordedAt");
  `)
}

export function getAnalyticsDb(): SqliteDbLike | null {
  if (analyticsDbInstance) return analyticsDbInstance
  if (analyticsDbInitError) return null

  try {
    const dbPath = resolveAnalyticsDbPath()
    analyticsDbPathResolved = dbPath
    const dir = path.dirname(dbPath)
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true })
    }

    // Node.js 22.3+/24 standard built-in loader (bypasses Turbopack CJS rewriting completely)
    const getBuiltin = (process as unknown as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule
    const sqliteMod = (typeof getBuiltin === "function" ? getBuiltin("node:sqlite") : null) as {
      DatabaseSync?: new (location: string) => SqliteDbLike
    } | null
    if (!sqliteMod?.DatabaseSync) {
      throw new Error("Node.js runtime does not expose built-in node:sqlite (requires Node >= 22.5)")
    }
    const db = new sqliteMod.DatabaseSync(dbPath)
    initializeAnalyticsSchema(db)
    analyticsDbInstance = db
    return db
  } catch (err) {
    analyticsDbInitError = err instanceof Error ? err.message : String(err)
    console.warn("[ControlCenter] Isolated analytics.db unavailable (fail-open):", analyticsDbInitError)
    return null
  }
}

export function getAnalyticsDbHealth(): {
  available: boolean
  path: string
  error: string | null
  latencyMs: number | null
  dbSizeBytes: number
  walSizeBytes: number
} {
  const db = getAnalyticsDb()
  if (!db) {
    return {
      available: false,
      path: analyticsDbPathResolved || resolveAnalyticsDbPath(),
      error: analyticsDbInitError || "Driver unavailable",
      latencyMs: null,
      dbSizeBytes: 0,
      walSizeBytes: 0,
    }
  }

  const started = Date.now()
  try {
    db.prepare("SELECT 1 AS ok").get()
    const latencyMs = Date.now() - started
    const dbSizeBytes = fs.existsSync(analyticsDbPathResolved)
      ? fs.statSync(analyticsDbPathResolved).size
      : 0
    const walPath = `${analyticsDbPathResolved}-wal`
    const walSizeBytes = fs.existsSync(walPath) ? fs.statSync(walPath).size : 0
    return {
      available: true,
      path: analyticsDbPathResolved,
      error: null,
      latencyMs,
      dbSizeBytes,
      walSizeBytes,
    }
  } catch (err) {
    return {
      available: false,
      path: analyticsDbPathResolved,
      error: err instanceof Error ? err.message : String(err),
      latencyMs: null,
      dbSizeBytes: 0,
      walSizeBytes: 0,
    }
  }
}

export function runAnalyticsRetentionPrune(): { deletedEvents: number; deletedVisitors: number; deletedSecurity: number } {
  const db = getAnalyticsDb()
  if (!db) return { deletedEvents: 0, deletedVisitors: 0, deletedSecurity: 0 }

  try {
    const cutoff30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
    const cutoff90d = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString()
    const cutoff7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
    const nowIso = new Date().toISOString()

    db.exec("BEGIN IMMEDIATE")
    const rEv = db.prepare(`DELETE FROM "CC_VisitEvent" WHERE "createdAt" < ?`).run(cutoff30d)
    const rSess = db.prepare(`DELETE FROM "CC_Session" WHERE "lastActivityAt" < ?`).run(cutoff30d)
    const rVis = db.prepare(`DELETE FROM "CC_Visitor" WHERE "lastSeenAt" < ?`).run(cutoff30d)
    const rSec = db.prepare(`DELETE FROM "CC_SecurityEvent" WHERE "createdAt" < ?`).run(cutoff90d)
    db.prepare(`DELETE FROM "CC_GeoIpCache" WHERE "expiresAt" < ?`).run(nowIso)
    db.prepare(`DELETE FROM "CC_SystemMetric" WHERE "recordedAt" < ?`).run(cutoff7d)
    db.exec("COMMIT")
    db.exec("PRAGMA wal_checkpoint(PASSIVE)")

    void rSess
    return {
      deletedEvents: Number(rEv.changes || 0),
      deletedVisitors: Number(rVis.changes || 0),
      deletedSecurity: Number(rSec.changes || 0),
    }
  } catch {
    try {
      db.exec("ROLLBACK")
    } catch {}
    return { deletedEvents: 0, deletedVisitors: 0, deletedSecurity: 0 }
  }
}
