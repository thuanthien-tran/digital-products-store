import { NextResponse } from "next/server"
import { requireControlCenterAuth } from "@/lib/control-center/permissions"
import { getAnalyticsDb } from "@/lib/control-center/analytics-db"
import { computeDecayedRiskScore } from "@/lib/control-center/security-engine"
import { writeAuditLog } from "@/lib/control-center/audit-log"

export const dynamic = "force-dynamic"

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireControlCenterAuth(req, "visitors.view_sensitive")
  if (!auth.authorized) return auth.response

  const { id } = await params
  const db = getAnalyticsDb()
  if (!db) {
    return NextResponse.json({ error: "Analytics DB unavailable" }, { status: 503 })
  }

  try {
    const visitor = db.prepare(`SELECT * FROM "CC_Visitor" WHERE "id" = ? LIMIT 1`).get(id)
    if (!visitor) {
      return NextResponse.json({ error: "Không tìm thấy khách truy cập" }, { status: 404 })
    }

    const sessions = db
      .prepare(
        `SELECT * FROM "CC_Session" WHERE "visitorId" = ? ORDER BY "lastActivityAt" DESC LIMIT 15`
      )
      .all(id)

    const events = db
      .prepare(
        `SELECT * FROM "CC_VisitEvent" WHERE "visitorId" = ? ORDER BY "createdAt" DESC LIMIT 50`
      )
      .all(id)

    const lastIp = String(visitor.lastIp || "")
    const ipProfileRaw = lastIp
      ? (db.prepare(`SELECT * FROM "CC_IpProfile" WHERE "ip" = ? LIMIT 1`).get(lastIp) as Record<string, unknown> | undefined)
      : undefined

    const ipProfile = ipProfileRaw
      ? {
          ...ipProfileRaw,
          decayedRiskScore: computeDecayedRiskScore(
            Number(ipProfileRaw.riskScore || 0),
            String(ipProfileRaw.riskUpdatedAt || new Date().toISOString())
          ),
        }
      : null

    const securityEvents = db
      .prepare(
        `SELECT * FROM "CC_SecurityEvent" WHERE "visitorId" = ? OR "ip" = ? ORDER BY "createdAt" DESC LIMIT 20`
      )
      .all(id, lastIp)

    // Record audit log for sensitive visitor detail view
    void writeAuditLog({
      actor: auth.username,
      action: "visitors.view_detail",
      resourceType: "cc_visitor",
      resourceId: id.slice(0, 24),
      result: "success",
      sourceIp: auth.sourceIp,
    })

    return NextResponse.json(
      {
        success: true,
        visitor,
        sessions,
        events,
        ipProfile,
        securityEvents,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    )
  } catch (err) {
    console.error("[GET /api/admin/control-center/visitors/[id]]", err)
    return NextResponse.json({ error: "Lỗi tải chi tiết khách truy cập" }, { status: 500 })
  }
}
