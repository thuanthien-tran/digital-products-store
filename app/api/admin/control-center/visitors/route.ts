import { NextResponse } from "next/server"
import { requireControlCenterAuth } from "@/lib/control-center/permissions"
import { getAnalyticsDb } from "@/lib/control-center/analytics-db"
import { flushTelemetryQueue } from "@/lib/control-center/telemetry-buffer"
import { maskIpAddress } from "@/lib/control-center/geoip"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const auth = await requireControlCenterAuth(req, "visitors.view")
  if (!auth.authorized) return auth.response

  flushTelemetryQueue()
  const db = getAnalyticsDb()
  if (!db) {
    return NextResponse.json(
      { success: true, available: false, rows: [], total: 0, page: 1, limit: 30 },
      { headers: { "Cache-Control": "private, no-store" } }
    )
  }

  const { searchParams } = new URL(req.url)
  const q = (searchParams.get("q") || "").trim()
  const country = (searchParams.get("country") || "").trim().toUpperCase()
  const device = (searchParams.get("device") || "").trim().toLowerCase()
  const onlineOnly = searchParams.get("online") === "1"
  const hideBots = searchParams.get("hideBots") !== "0"
  const page = Math.max(1, Number(searchParams.get("page") || 1))
  const limit = Math.max(1, Math.min(50, Number(searchParams.get("limit") || 25)))
  const offset = (page - 1) * limit

  const clauses: string[] = []
  const params: unknown[] = []

  if (hideBots) {
    clauses.push(`"isBot" = 0`)
  }
  if (onlineOnly) {
    const cutoff5m = new Date(Date.now() - 5 * 60 * 1000).toISOString()
    clauses.push(`"lastSeenAt" >= ?`)
    params.push(cutoff5m)
  }
  if (country) {
    clauses.push(`UPPER(COALESCE("lastCountry", '')) = ?`)
    params.push(country)
  }
  if (device && ["desktop", "mobile", "tablet", "bot"].includes(device)) {
    clauses.push(`LOWER(COALESCE("lastDeviceType", '')) = ?`)
    params.push(device)
  }
  if (q) {
    clauses.push(
      `("lastIp" LIKE ? OR "id" LIKE ? OR COALESCE("lastCity", '') LIKE ? OR COALESCE("lastIsp", '') LIKE ?)`
    )
    const pat = `%${q}%`
    params.push(pat, pat, pat, pat)
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : ""
  const canViewFullIp = auth.permissions.has("visitors.view_sensitive")
  const onlineCutoffMs = Date.now() - 5 * 60 * 1000

  try {
    const total = Number(
      (db.prepare(`SELECT COUNT(*) AS cnt FROM "CC_Visitor" ${whereSql}`).get(...params) as { cnt?: number })?.cnt || 0
    )

    const rows = db
      .prepare(
        `SELECT * FROM "CC_Visitor" ${whereSql} ORDER BY "lastSeenAt" DESC LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset)
      .map((r) => ({
        id: String(r.id),
        firstSeenAt: String(r.firstSeenAt),
        lastSeenAt: String(r.lastSeenAt),
        isOnline: new Date(String(r.lastSeenAt)).getTime() >= onlineCutoffMs,
        totalSessions: Number(r.totalSessions || 1),
        totalPageViews: Number(r.totalPageViews || 0),
        isReturning: Boolean(r.isReturning),
        isBot: Boolean(r.isBot),
        lastIp: canViewFullIp ? String(r.lastIp) : maskIpAddress(String(r.lastIp)),
        lastCountry: (r.lastCountry as string) || null,
        lastRegion: (r.lastRegion as string) || null,
        lastCity: (r.lastCity as string) || null,
        lastIsp: (r.lastIsp as string) || null,
        lastDeviceType: (r.lastDeviceType as string) || "unknown",
        lastBrowser: (r.lastBrowser as string) || "Unknown",
        lastOs: (r.lastOs as string) || "Unknown",
      }))

    return NextResponse.json(
      { success: true, available: true, rows, total, page, limit },
      { headers: { "Cache-Control": "private, no-store" } }
    )
  } catch (err) {
    console.error("[GET /api/admin/control-center/visitors]", err)
    return NextResponse.json(
      { error: "Không thể đọc danh sách truy cập" },
      { status: 500, headers: { "Cache-Control": "private, no-store" } }
    )
  }
}
