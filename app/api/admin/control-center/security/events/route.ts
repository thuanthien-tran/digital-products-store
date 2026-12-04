import { NextResponse } from "next/server"
import { requireControlCenterAuth } from "@/lib/control-center/permissions"
import { getAnalyticsDb } from "@/lib/control-center/analytics-db"
import { computeDecayedRiskScore } from "@/lib/control-center/security-engine"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const auth = await requireControlCenterAuth(req, "security.view")
  if (!auth.authorized) return auth.response

  const db = getAnalyticsDb()
  if (!db) {
    return NextResponse.json(
      { success: true, available: false, events: [], highRiskIps: [] },
      { headers: { "Cache-Control": "private, no-store" } }
    )
  }

  try {
    const events = db
      .prepare(`SELECT * FROM "CC_SecurityEvent" ORDER BY "createdAt" DESC LIMIT 60`)
      .all()
      .map((r) => ({
        ...r,
        dryRun: Boolean(r.dryRun),
        resolved: Boolean(r.resolved),
        reasons: (() => {
          try {
            return JSON.parse(String(r.reasonsJson || "[]"))
          } catch {
            return []
          }
        })(),
      }))

    const rawIps = db
      .prepare(
        `SELECT * FROM "CC_IpProfile" WHERE "riskScore" > 0 OR "securityEventCount" > 0 ORDER BY "riskScore" DESC, "lastSeenAt" DESC LIMIT 30`
      )
      .all()

    const highRiskIps = rawIps
      .map((r) => {
        const decayedRiskScore = computeDecayedRiskScore(
          Number(r.riskScore || 0),
          String(r.riskUpdatedAt || new Date().toISOString())
        )
        const level =
          decayedRiskScore >= 75
            ? "critical"
            : decayedRiskScore >= 50
            ? "high"
            : decayedRiskScore >= 25
            ? "medium"
            : "low"
        return {
          ip: String(r.ip),
          country: (r.country as string) || null,
          city: (r.city as string) || null,
          isp: (r.isp as string) || null,
          securityEventCount: Number(r.securityEventCount || 0),
          requestCount24h: Number(r.requestCount24h || 0),
          riskScore: decayedRiskScore,
          riskLevel: level,
          lastSeenAt: String(r.lastSeenAt),
        }
      })
      .sort((a, b) => b.riskScore - a.riskScore)

    return NextResponse.json(
      { success: true, available: true, events, highRiskIps },
      { headers: { "Cache-Control": "private, no-store" } }
    )
  } catch (err) {
    console.error("[GET /api/admin/control-center/security/events]", err)
    return NextResponse.json({ error: "Không thể tải sự kiện bảo mật" }, { status: 500 })
  }
}
