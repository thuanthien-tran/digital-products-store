import { NextResponse } from "next/server"
import { requireControlCenterAuth } from "@/lib/control-center/permissions"
import {
  createSecurityRule,
  listSecurityRules,
  SecurityRuleScope,
  SecurityRuleType,
  toggleSecurityRule,
} from "@/lib/control-center/security-engine"
import { writeAuditLog } from "@/lib/control-center/audit-log"

export const dynamic = "force-dynamic"

const VALID_RULE_TYPES = new Set<SecurityRuleType>([
  "allow_ip",
  "block_ip",
  "temp_ban",
  "country_rule",
  "log_only",
])
const VALID_SCOPES = new Set<SecurityRuleScope>(["all", "storefront", "api", "admin", "lookup"])

export async function GET(req: Request) {
  const auth = await requireControlCenterAuth(req, "security.view")
  if (!auth.authorized) return auth.response

  const rules = await listSecurityRules(false)
  return NextResponse.json(
    {
      success: true,
      rules,
      emergencyBypassActive: process.env.CC_SECURITY_EMERGENCY_BYPASS === "1",
      currentAdminIp: auth.sourceIp,
    },
    { headers: { "Cache-Control": "private, no-store" } }
  )
}

export async function POST(req: Request) {
  const auth = await requireControlCenterAuth(req, "security.manage_rules")
  if (!auth.authorized) return auth.response

  const body = await req.json().catch(() => ({}))
  const ruleType = String(body.ruleType || "") as SecurityRuleType
  const scope = (String(body.scope || "all") as SecurityRuleScope)
  const target = String(body.target || "").trim()
  const reason = String(body.reason || "").trim()

  if (!VALID_RULE_TYPES.has(ruleType)) {
    return NextResponse.json({ error: "Loại quy tắc bảo mật không hợp lệ" }, { status: 400 })
  }
  if (!VALID_SCOPES.has(scope)) {
    return NextResponse.json({ error: "Phạm vi áp dụng không hợp lệ" }, { status: 400 })
  }
  if (!target) {
    return NextResponse.json({ error: "Vui lòng nhập IP, CIDR hoặc mã quốc gia" }, { status: 400 })
  }

  const res = await createSecurityRule({
    ruleType,
    target,
    scope,
    priority: body.priority !== undefined ? Number(body.priority) : undefined,
    dryRun: body.dryRun !== false, // Dry-run ON by default
    reason: reason || "Quy tắc tạo từ Security Center",
    createdBy: auth.username,
    expiresInMinutes: body.expiresInMinutes ? Number(body.expiresInMinutes) : null,
    adminIp: auth.sourceIp,
  })

  if (!res.ok) {
    await writeAuditLog({
      actor: auth.username,
      action: "security.rule_create",
      resourceType: "cc_ip_rule",
      resourceId: target,
      result: "denied",
      sourceIp: auth.sourceIp,
      after: { ruleType, target, scope, error: res.error },
    })
    return NextResponse.json({ error: res.error }, { status: 400 })
  }

  await writeAuditLog({
    actor: auth.username,
    action: "security.rule_create",
    resourceType: "cc_ip_rule",
    resourceId: res.rule.id,
    result: "success",
    sourceIp: auth.sourceIp,
    after: {
      ruleType: res.rule.ruleType,
      target: res.rule.target,
      scope: res.rule.scope,
      dryRun: res.rule.dryRun,
      expiresAt: res.rule.expiresAt,
    },
  })

  return NextResponse.json(
    { success: true, rule: res.rule, conflicts: res.conflicts },
    { headers: { "Cache-Control": "private, no-store" } }
  )
}

export async function PATCH(req: Request) {
  const auth = await requireControlCenterAuth(req, "security.manage_rules")
  if (!auth.authorized) return auth.response

  const body = await req.json().catch(() => ({}))
  const id = String(body.id || "").trim()
  if (!id) {
    return NextResponse.json({ error: "Thiếu ID quy tắc" }, { status: 400 })
  }

  const updated = await toggleSecurityRule(id, {
    isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
    dryRun: typeof body.dryRun === "boolean" ? body.dryRun : undefined,
  })

  if (!updated) {
    return NextResponse.json({ error: "Không tìm thấy quy tắc" }, { status: 404 })
  }

  await writeAuditLog({
    actor: auth.username,
    action: "security.rule_update",
    resourceType: "cc_ip_rule",
    resourceId: updated.id,
    result: "success",
    sourceIp: auth.sourceIp,
    after: { isActive: updated.isActive, dryRun: updated.dryRun, version: updated.version },
  })

  return NextResponse.json(
    { success: true, rule: updated },
    { headers: { "Cache-Control": "private, no-store" } }
  )
}
