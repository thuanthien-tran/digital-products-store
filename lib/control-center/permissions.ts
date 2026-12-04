import { NextResponse } from "next/server"
import { verifyAdminRequest } from "@/lib/auth"
import { getClientIp } from "@/lib/rate-limit"

export type ControlCenterPermission =
  | "analytics.view"
  | "visitors.view"
  | "visitors.view_sensitive"
  | "visitors.export"
  | "security.view"
  | "security.manage_rules"
  | "security.block_ip"
  | "sessions.manage"
  | "audit.view"
  | "monitoring.view"
  | "operations.manage"

export interface ControlCenterAuthContext {
  authorized: true
  username: string
  sourceIp: string
  permissions: Set<ControlCenterPermission>
}

export interface ControlCenterAuthDenied {
  authorized: false
  response: NextResponse
}

const ALL_ADMIN_PERMISSIONS: ControlCenterPermission[] = [
  "analytics.view",
  "visitors.view",
  "visitors.view_sensitive",
  "visitors.export",
  "security.view",
  "security.manage_rules",
  "security.block_ip",
  "sessions.manage",
  "audit.view",
  "monitoring.view",
  "operations.manage",
]

function verifySameOriginCsrf(req: Request): boolean {
  const method = req.method.toUpperCase()
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true
  const origin = req.headers.get("origin")
  const host = req.headers.get("host")
  if (!origin || !host) return true
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

export async function requireControlCenterAuth(
  req: Request,
  requiredPermission: ControlCenterPermission
): Promise<ControlCenterAuthContext | ControlCenterAuthDenied> {
  if (!verifySameOriginCsrf(req)) {
    return {
      authorized: false,
      response: NextResponse.json(
        { error: "Cross-origin state-changing request blocked (CSRF protection)" },
        { status: 403, headers: { "Cache-Control": "private, no-store" } }
      ),
    }
  }

  const admin = await verifyAdminRequest(req)
  if (!admin.authenticated || !admin.username) {
    return {
      authorized: false,
      response: NextResponse.json(
        { error: "Unauthorized: Yêu cầu quyền Quản trị viên" },
        { status: 401, headers: { "Cache-Control": "private, no-store" } }
      ),
    }
  }

  // Current CapyGo architecture has super-admin accounts; RBAC hook is ready for future scoped roles
  const permissions = new Set<ControlCenterPermission>(ALL_ADMIN_PERMISSIONS)
  if (!permissions.has(requiredPermission)) {
    return {
      authorized: false,
      response: NextResponse.json(
        { error: `Forbidden: Thiếu quyền ${requiredPermission}` },
        { status: 403, headers: { "Cache-Control": "private, no-store" } }
      ),
    }
  }

  return {
    authorized: true,
    username: admin.username,
    sourceIp: getClientIp(req),
    permissions,
  }
}
