import { NextResponse } from "next/server"
import { verifyAdminRequest } from "@/lib/auth"
import { requireControlCenterAuth } from "@/lib/control-center/permissions"
import {
  hashSessionJti,
  listAdminSessions,
  revokeAdminSessionById,
  revokeOtherAdminSessions,
} from "@/lib/control-center/admin-sessions"
import { writeAuditLog } from "@/lib/control-center/audit-log"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const auth = await requireControlCenterAuth(req, "sessions.manage")
  if (!auth.authorized) return auth.response

  const adminInfo = await verifyAdminRequest(req)
  const currentHashedId = adminInfo.jti ? hashSessionJti(adminInfo.jti) : null
  const sessions = await listAdminSessions(50)

  return NextResponse.json(
    {
      success: true,
      currentSessionId: currentHashedId,
      sessions: sessions.map((s) => ({
        ...s,
        isCurrent: currentHashedId === s.id,
        isActive: !s.revokedAt && new Date(s.expiresAt).getTime() > Date.now(),
      })),
    },
    { headers: { "Cache-Control": "private, no-store" } }
  )
}

export async function DELETE(req: Request) {
  const auth = await requireControlCenterAuth(req, "sessions.manage")
  if (!auth.authorized) return auth.response

  const adminInfo = await verifyAdminRequest(req)
  const body = await req.json().catch(() => ({}))
  const mode = String(body.mode || "single")
  const sessionId = String(body.sessionId || "").trim()

  if (mode === "others") {
    const count = await revokeOtherAdminSessions(
      adminInfo.jti || null,
      auth.username,
      "revoked_by_admin_others"
    )
    await writeAuditLog({
      actor: auth.username,
      action: "admin.sessions_revoke_others",
      resourceType: "admin_session",
      resourceId: "all_others",
      result: "success",
      sourceIp: auth.sourceIp,
      after: { revokedCount: count },
    })
    return NextResponse.json(
      { success: true, revokedCount: count },
      { headers: { "Cache-Control": "private, no-store" } }
    )
  }

  if (!sessionId) {
    return NextResponse.json({ error: "Thiếu sessionId cần thu hồi" }, { status: 400 })
  }

  await revokeAdminSessionById(sessionId, "revoked_by_admin")
  await writeAuditLog({
    actor: auth.username,
    action: "admin.session_revoke",
    resourceType: "admin_session",
    resourceId: sessionId.slice(0, 16),
    result: "success",
    sourceIp: auth.sourceIp,
  })

  return NextResponse.json(
    { success: true },
    { headers: { "Cache-Control": "private, no-store" } }
  )
}
