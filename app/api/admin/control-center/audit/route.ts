import { NextResponse } from "next/server"
import { requireControlCenterAuth } from "@/lib/control-center/permissions"
import { listAuditLogs, verifyAuditLogChain } from "@/lib/control-center/audit-log"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const auth = await requireControlCenterAuth(req, "audit.view")
  if (!auth.authorized) return auth.response

  const { searchParams } = new URL(req.url)
  const verify = searchParams.get("verify") === "1"
  const actor = searchParams.get("actor") || undefined
  const action = searchParams.get("action") || undefined
  const page = Math.max(1, Number(searchParams.get("page") || 1))
  const limit = Math.max(1, Math.min(100, Number(searchParams.get("limit") || 30)))

  const [{ rows, total }, integrity] = await Promise.all([
    listAuditLogs({ actor, action, page, limit }),
    verify ? verifyAuditLogChain(500) : Promise.resolve(null),
  ])

  return NextResponse.json(
    {
      success: true,
      rows,
      total,
      page,
      limit,
      integrity,
    },
    { headers: { "Cache-Control": "private, no-store" } }
  )
}
