import crypto from "node:crypto"
import { getAnalyticsDb } from "./analytics-db"
import { isBotUserAgent } from "@/lib/analytics"
import { GeoIpResult } from "./geoip"

export type ClientTelemetryEventType = "page_view" | "product_view" | "heartbeat"

const ALLOWED_CLIENT_EVENTS = new Set<string>(["page_view", "product_view", "heartbeat"])
const SESSION_TIMEOUT_MS = 30 * 60 * 1000 // 30-minute inactivity session boundary
const MAX_QUEUE_SIZE = 500
const FLUSH_INTERVAL_MS = 2_000
const DEDUP_WINDOW_MS = 3_000

export interface QueuedTelemetryItem {
  eventId: string
  visitorId: string
  ip: string
  geo: GeoIpResult
  eventType: ClientTelemetryEventType
  routeTemplate: string
  referrerHost: string | null
  utmSource: string | null
  utmMedium: string | null
  utmCampaign: string | null
  userAgent: string
  viewport: string | null
  language: string | null
  timezone: string | null
  createdAt: string
}

const telemetryQueue: QueuedTelemetryItem[] = []
const recentDedup = new Map<string, number>()
let droppedEventsCount = 0
let flushedBatchesCount = 0
let totalFlushedEvents = 0
let flusherStarted = false
let shutdownHooked = false

export function sanitizeClientEventType(raw: unknown): ClientTelemetryEventType {
  if (typeof raw === "string" && ALLOWED_CLIENT_EVENTS.has(raw)) {
    return raw as ClientTelemetryEventType
  }
  return "page_view"
}

/**
 * Strips all query params and normalizes sensitive dynamic routes (e.g. /order/<id> -> /order/[id]).
 */
export function sanitizeRouteTemplate(rawPath: unknown): string {
  if (typeof rawPath !== "string") return "/"
  const clean = rawPath.trim().split("?")[0].split("#")[0] || "/"
  if (!clean.startsWith("/")) return "/"
  const normalized = clean
    .replace(/^\/order\/[^/]+/i, "/order/[id]")
    .replace(/^\/admin\/products\/preview\/[^/]+/i, "/admin/products/preview/[id]")
    .replace(/^\/admin\/fatcat\/preview\/[^/]+/i, "/admin/fatcat/preview/[id]")
    .replace(/[^a-zA-Z0-9/_.\-[\]]/g, "")
  return normalized.slice(0, 120) || "/"
}

export function sanitizeReferrerHost(rawRef: unknown): string | null {
  if (typeof rawRef !== "string" || !rawRef.trim()) return null
  try {
    const parsed = new URL(rawRef.trim())
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null
    return parsed.hostname.toLowerCase().slice(0, 100)
  } catch {
    return null
  }
}

export function sanitizeUtmValue(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const clean = raw.trim().replace(/[^a-zA-Z0-9_.-]/g, "").slice(0, 48)
  return clean || null
}

export function parseUserAgentSummary(ua: string): {
  browser: string
  browserVersion: string | null
  os: string
  deviceType: "desktop" | "mobile" | "tablet" | "bot"
  isBot: boolean
} {
  const s = ua || ""
  if (isBotUserAgent(s)) {
    return { browser: "Bot/Crawler", browserVersion: null, os: "Automated", deviceType: "bot", isBot: true }
  }

  let os = "Unknown"
  if (/Windows NT/i.test(s)) os = "Windows"
  else if (/iPhone|iPad|iPod/i.test(s)) os = "iOS"
  else if (/Android/i.test(s)) os = "Android"
  else if (/Mac OS X/i.test(s)) os = "macOS"
  else if (/Linux/i.test(s)) os = "Linux"

  let deviceType: "desktop" | "mobile" | "tablet" = "desktop"
  if (/iPad|Tablet/i.test(s)) deviceType = "tablet"
  else if (/Mobile|iPhone|Android/i.test(s)) deviceType = "mobile"

  let browser = "Other"
  let browserVersion: string | null = null
  const matchers: Array<[string, RegExp]> = [
    ["Edge", /Edg\/([\d.]+)/i],
    ["Opera", /OPR\/([\d.]+)/i],
    ["Chrome", /Chrome\/([\d.]+)/i],
    ["Firefox", /Firefox\/([\d.]+)/i],
    ["Safari", /Version\/([\d.]+).*Safari/i],
  ]
  for (const [name, re] of matchers) {
    const m = s.match(re)
    if (m) {
      browser = name
      browserVersion = m[1]?.split(".")[0] || null
      break
    }
  }

  return { browser, browserVersion, os, deviceType, isBot: false }
}

function ensureFlusherRunning(): void {
  if (!flusherStarted) {
    flusherStarted = true
    const timer = setInterval(() => {
      flushTelemetryQueue()
    }, FLUSH_INTERVAL_MS)
    if (typeof timer.unref === "function") timer.unref()
  }

  if (!shutdownHooked) {
    shutdownHooked = true
    const onExit = () => {
      flushTelemetryQueue()
    }
    process.once("SIGINT", onExit)
    process.once("SIGTERM", onExit)
  }
}

export function enqueueTelemetryEvent(item: Omit<QueuedTelemetryItem, "eventId" | "createdAt">): boolean {
  ensureFlusherRunning()

  const now = Date.now()
  // Deduplicate rapid duplicate pings from same visitor + route within 3s
  const dedupKey = `${item.visitorId}|${item.eventType}|${item.routeTemplate}`
  const lastAt = recentDedup.get(dedupKey)
  if (lastAt && now - lastAt < DEDUP_WINDOW_MS) {
    return false
  }
  recentDedup.set(dedupKey, now)
  if (recentDedup.size > 2000) {
    for (const [k, ts] of recentDedup.entries()) {
      if (now - ts > DEDUP_WINDOW_MS * 2) recentDedup.delete(k)
    }
  }

  if (telemetryQueue.length >= MAX_QUEUE_SIZE) {
    telemetryQueue.shift()
    droppedEventsCount += 1
  }

  telemetryQueue.push({
    ...item,
    eventId: `ev_${crypto.randomBytes(10).toString("hex")}`,
    createdAt: new Date(now).toISOString(),
  })

  if (telemetryQueue.length >= 50) {
    flushTelemetryQueue()
  }
  return true
}

export function flushTelemetryQueue(): number {
  if (telemetryQueue.length === 0) return 0
  const db = getAnalyticsDb()
  if (!db) {
    droppedEventsCount += telemetryQueue.length
    telemetryQueue.length = 0
    return 0
  }

  const batch = telemetryQueue.splice(0, telemetryQueue.length)
  try {
    db.exec("BEGIN IMMEDIATE")

    const getVisitor = db.prepare(`SELECT "id", "firstSeenAt" FROM "CC_Visitor" WHERE "id" = ? LIMIT 1`)
    const upsertVisitor = db.prepare(`
      INSERT INTO "CC_Visitor" (
        "id", "firstSeenAt", "lastSeenAt", "totalSessions", "totalPageViews", "isReturning",
        "isBot", "lastIp", "lastCountry", "lastRegion", "lastCity", "lastIsp",
        "lastDeviceType", "lastBrowser", "lastOs"
      ) VALUES (?, ?, ?, 1, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT("id") DO UPDATE SET
        "lastSeenAt" = excluded."lastSeenAt",
        "totalSessions" = "CC_Visitor"."totalSessions" + ?,
        "totalPageViews" = "CC_Visitor"."totalPageViews" + ?,
        "isReturning" = CASE WHEN "CC_Visitor"."totalSessions" + ? > 1 THEN 1 ELSE "CC_Visitor"."isReturning" END,
        "isBot" = excluded."isBot",
        "lastIp" = excluded."lastIp",
        "lastCountry" = COALESCE(excluded."lastCountry", "CC_Visitor"."lastCountry"),
        "lastRegion" = COALESCE(excluded."lastRegion", "CC_Visitor"."lastRegion"),
        "lastCity" = COALESCE(excluded."lastCity", "CC_Visitor"."lastCity"),
        "lastIsp" = COALESCE(excluded."lastIsp", "CC_Visitor"."lastIsp"),
        "lastDeviceType" = excluded."lastDeviceType",
        "lastBrowser" = excluded."lastBrowser",
        "lastOs" = excluded."lastOs"
    `)

    const getLatestSession = db.prepare(`
      SELECT "id", "startedAt", "lastActivityAt", "ipLast"
      FROM "CC_Session"
      WHERE "visitorId" = ?
      ORDER BY "lastActivityAt" DESC
      LIMIT 1
    `)

    const insertSession = db.prepare(`
      INSERT INTO "CC_Session" (
        "id", "visitorId", "startedAt", "lastActivityAt", "durationSec", "pageViews",
        "entryRoute", "exitRoute", "referrerHost", "utmSource", "utmMedium", "utmCampaign",
        "ipStart", "ipLast", "ipChangeCount", "country", "region", "city",
        "deviceType", "os", "browser", "browserVersion", "viewport", "language", "timezone", "isBot"
      ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)

    const updateSession = db.prepare(`
      UPDATE "CC_Session"
      SET "lastActivityAt" = ?,
          "durationSec" = ?,
          "pageViews" = "pageViews" + ?,
          "exitRoute" = ?,
          "ipLast" = ?,
          "ipChangeCount" = "ipChangeCount" + ?
      WHERE "id" = ?
    `)

    const insertEvent = db.prepare(`
      INSERT INTO "CC_VisitEvent" (
        "id", "sessionId", "visitorId", "ip", "eventType", "routeTemplate", "referrerHost", "createdAt"
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)

    const upsertIpProfile = db.prepare(`
      INSERT INTO "CC_IpProfile" (
        "ip", "ipVersion", "country", "region", "city", "isp", "asn", "org",
        "isVpnSignal", "firstSeenAt", "lastSeenAt", "requestCount24h", "riskUpdatedAt", "geoUpdatedAt"
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT("ip") DO UPDATE SET
        "country" = COALESCE(excluded."country", "CC_IpProfile"."country"),
        "region" = COALESCE(excluded."region", "CC_IpProfile"."region"),
        "city" = COALESCE(excluded."city", "CC_IpProfile"."city"),
        "isp" = COALESCE(excluded."isp", "CC_IpProfile"."isp"),
        "asn" = COALESCE(excluded."asn", "CC_IpProfile"."asn"),
        "org" = COALESCE(excluded."org", "CC_IpProfile"."org"),
        "lastSeenAt" = excluded."lastSeenAt",
        "requestCount24h" = "CC_IpProfile"."requestCount24h" + 1
    `)

    for (const item of batch) {
      const ua = parseUserAgentSummary(item.userAgent)
      const isPageView = item.eventType === "page_view" || item.eventType === "product_view" ? 1 : 0
      const latestSession = getLatestSession.get(item.visitorId) as
        | { id: string; startedAt: string; lastActivityAt: string; ipLast: string }
        | undefined

      const itemTs = new Date(item.createdAt).getTime()
      const sessionActive =
        latestSession &&
        itemTs - new Date(latestSession.lastActivityAt).getTime() <= SESSION_TIMEOUT_MS

      let sessionId: string
      let newSessionDelta = 0

      if (sessionActive && latestSession) {
        sessionId = latestSession.id
        const durationSec = Math.max(
          0,
          Math.floor((itemTs - new Date(latestSession.startedAt).getTime()) / 1000)
        )
        const ipChanged = latestSession.ipLast !== item.ip ? 1 : 0
        updateSession.run(
          item.createdAt,
          durationSec,
          isPageView,
          item.routeTemplate,
          item.ip,
          ipChanged,
          sessionId
        )
      } else {
        sessionId = `sess_${crypto.randomBytes(10).toString("hex")}`
        const existingVisitor = getVisitor.get(item.visitorId)
        newSessionDelta = existingVisitor ? 1 : 0
        insertSession.run(
          sessionId,
          item.visitorId,
          item.createdAt,
          item.createdAt,
          Math.max(1, isPageView),
          item.routeTemplate,
          item.routeTemplate,
          item.referrerHost,
          item.utmSource,
          item.utmMedium,
          item.utmCampaign,
          item.ip,
          item.ip,
          item.geo.country,
          item.geo.region,
          item.geo.city,
          ua.deviceType,
          ua.os,
          ua.browser,
          ua.browserVersion,
          item.viewport,
          item.language,
          item.timezone,
          ua.isBot ? 1 : 0
        )
      }

      upsertVisitor.run(
        item.visitorId,
        item.createdAt,
        item.createdAt,
        Math.max(1, isPageView),
        ua.isBot ? 1 : 0,
        item.ip,
        item.geo.country,
        item.geo.region,
        item.geo.city,
        item.geo.isp,
        ua.deviceType,
        ua.browser,
        ua.os,
        newSessionDelta,
        isPageView,
        newSessionDelta
      )

      if (isPageView) {
        insertEvent.run(
          item.eventId,
          sessionId,
          item.visitorId,
          item.ip,
          item.eventType,
          item.routeTemplate,
          item.referrerHost,
          item.createdAt
        )
      }

      upsertIpProfile.run(
        item.ip,
        item.geo.ipVersion,
        item.geo.country,
        item.geo.region,
        item.geo.city,
        item.geo.isp,
        item.geo.asn,
        item.geo.org,
        item.geo.isVpnSignal ? 1 : 0,
        item.createdAt,
        item.createdAt,
        item.createdAt,
        item.geo.source !== "unknown" ? item.createdAt : null
      )
    }

    db.exec("COMMIT")
    flushedBatchesCount += 1
    totalFlushedEvents += batch.length
    return batch.length
  } catch (err) {
    try {
      db.exec("ROLLBACK")
    } catch {}
    droppedEventsCount += batch.length
    console.warn("[ControlCenter] Telemetry batch flush error (fail-open):", err instanceof Error ? err.message : err)
    return 0
  }
}

export function getTelemetryBufferStats() {
  return {
    queueLength: telemetryQueue.length,
    maxQueueSize: MAX_QUEUE_SIZE,
    droppedEvents: droppedEventsCount,
    flushedBatches: flushedBatchesCount,
    totalFlushedEvents,
  }
}
