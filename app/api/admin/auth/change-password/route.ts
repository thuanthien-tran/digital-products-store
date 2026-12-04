import crypto from "node:crypto"
import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { prisma } from "@/lib/db"
import {
  verifyAdminRequest,
  createAdminToken,
} from "@/lib/auth"
import { bumpAuthTokenVersion } from "@/lib/auth-revocation"
import { getClientIp } from "@/lib/rate-limit"
import { recordAdminSession, revokeOtherAdminSessions } from "@/lib/control-center/admin-sessions"
import { writeAuditLog } from "@/lib/control-center/audit-log"
import {
  verifyPassword,
  hashPassword,
  timingSafeEqualStr,
} from "@/lib/password"

export async function POST(req: Request) {
  try {
    // 1. Verify admin session
    const auth = await verifyAdminRequest(req)
    if (!auth.authenticated || !auth.username) {
      return NextResponse.json(
        { error: "Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại." },
        { status: 401 }
      )
    }

    // 2. Parse request body
    const body = await req.json()
    const currentPassword = String(body.currentPassword || "")
    const newPassword = String(body.newPassword || "")
    const confirmPassword = String(body.confirmPassword || "")

    // 3. Validation checks
    if (!currentPassword) {
      return NextResponse.json({ error: "Vui lòng nhập mật khẩu hiện tại" }, { status: 400 })
    }

    if (!newPassword) {
      return NextResponse.json({ error: "Vui lòng nhập mật khẩu mới" }, { status: 400 })
    }

    if (newPassword.length < 8) {
      return NextResponse.json({ error: "Mật khẩu mới phải có tối thiểu 8 ký tự" }, { status: 400 })
    }

    if (newPassword !== confirmPassword) {
      return NextResponse.json({ error: "Mật khẩu xác nhận không khớp với mật khẩu mới" }, { status: 400 })
    }

    if (currentPassword === newPassword) {
      return NextResponse.json({ error: "Mật khẩu mới không được trùng với mật khẩu hiện tại" }, { status: 400 })
    }

    // 4. Verify current password
    const username = auth.username
    const dbAdmin = await prisma.admin.findUnique({
      where: { username },
    })

    let isCurrentPassValid = false

    if (dbAdmin) {
      isCurrentPassValid = verifyPassword(currentPassword, dbAdmin.passwordHash)
    } else {
      // Fallback against env
      const expectedPass = process.env.ADMIN_PASSWORD
      if (expectedPass) {
        isCurrentPassValid = timingSafeEqualStr(currentPassword, expectedPass)
      }
    }

    if (!isCurrentPassValid) {
      return NextResponse.json({ error: "Mật khẩu hiện tại không chính xác" }, { status: 400 })
    }

    // 5. Hash new password and save to database
    const newHash = hashPassword(newPassword)
    await prisma.admin.upsert({
      where: { username },
      update: { passwordHash: newHash },
      create: { username, passwordHash: newHash },
    })

    // 6. Revoke all previously issued admin tokens immediately
    const nextTokenVersion = await bumpAuthTokenVersion("admin")
    const newSessionJti = crypto.randomUUID()
    const clientIp = getClientIp(req)
    await revokeOtherAdminSessions(null, username, "password_changed")
    await recordAdminSession({
      jti: newSessionJti,
      username,
      ip: clientIp,
      userAgent: req.headers.get("user-agent"),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    })
    await writeAuditLog({
      actor: username,
      action: "admin.password_change",
      resourceType: "admin",
      resourceId: username,
      result: "success",
      sourceIp: clientIp,
      after: { tokenVersion: nextTokenVersion },
    })

    // 7. Re-issue fresh token with new version & session ID to keep current admin seamlessly logged in
    const newToken = await createAdminToken(username, nextTokenVersion, newSessionJti)
    const cookieStore = await cookies()
    cookieStore.set("admin_token", newToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24,
      path: "/",
    })

    return NextResponse.json({
      success: true,
      message: "Đổi mật khẩu thành công! Mật khẩu mới đã có hiệu lực ngay lập tức.",
    })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
