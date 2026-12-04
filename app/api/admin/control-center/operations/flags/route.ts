import { NextResponse } from "next/server"
import { requireControlCenterAuth } from "@/lib/control-center/permissions"
import {
  CONTROL_CENTER_FLAGS,
  ControlCenterFlagKey,
  getAllFeatureFlags,
  setFeatureFlag,
} from "@/lib/control-center/feature-flags"
import { runAnalyticsRetentionPrune } from "@/lib/control-center/analytics-db"
import { writeAuditLog } from "@/lib/control-center/audit-log"

export const dynamic = "force-dynamic"

const VALID_FLAG_KEYS = new Set<string>(CONTROL_CENTER_FLAGS.map((f) => f.key))

export async function GET(req: Request) {
  const auth = await requireControlCenterAuth(req, "operations.manage")
  if (!auth.authorized) return auth.response

  const flags = await getAllFeatureFlags()
  return NextResponse.json(
    { success: true, flags },
    { headers: { "Cache-Control": "private, no-store" } }
  )
}

export async function PUT(req: Request) {
  const auth = await requireControlCenterAuth(req, "operations.manage")
  if (!auth.authorized) return auth.response

  const body = await req.json().catch(() => ({}))
  const key = String(body.key || "").trim()
  const enabled = Boolean(body.enabled)

  if (!VALID_FLAG_KEYS.has(key)) {
    return NextResponse.json({ error: "Feature flag không hợp lệ" }, { status: 400 })
  }

  const flags = await setFeatureFlag(key as ControlCenterFlagKey, enabled, auth.username)
  await writeAuditLog({
    actor: auth.username,
    action: "operations.feature_flag_update",
    resourceType: "cc_feature_flag",
    resourceId: key,
    result: "success",
    sourceIp: auth.sourceIp,
    after: { key, enabled },
  })

  return NextResponse.json(
    { success: true, flags },
    { headers: { "Cache-Control": "private, no-store" } }
  )
}

export async function POST(req: Request) {
  const auth = await requireControlCenterAuth(req, "operations.manage")
  if (!auth.authorized) return auth.response

  const body = await req.json().catch(() => ({}))
  if (body.action === "prune_retention") {
    const result = runAnalyticsRetentionPrune()
    await writeAuditLog({
      actor: auth.username,
      action: "operations.analytics_prune",
      resourceType: "analytics_db",
      resourceId: "retention_prune",
      result: "success",
      sourceIp: auth.sourceIp,
      after: result,
    })
    return NextResponse.json(
      { success: true, result },
      { headers: { "Cache-Control": "private, no-store" } }
    )
  }

  return NextResponse.json({ error: "Hành động không hợp lệ" }, { status: 400 })
}
