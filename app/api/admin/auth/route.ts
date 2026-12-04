import crypto from "node:crypto"
import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { prisma } from "@/lib/db"
import {
  createAdminToken,
  checkLoginRateLimit,
} from "@/lib/auth"
import { getAuthTokenVersion } from "@/lib/auth-revocation"
import { getClientIp } from "@/lib/rate-limit"
import { recordAdminSession } from "@/lib/control-center/admin-sessions"
import { writeAuditLog } from "@/lib/control-center/audit-log"
import { recordSecurityEvent } from "@/lib/control-center/security-engine"
import {
  verifyPassword,
  hashPassword,
  timingSafeEqualStr,
} from "@/lib/password"

export async function POST(req: Request) {
  try {
    // 1. Origin / Referer validation to prevent cross-site form/fetch CSRF
    const origin = req.headers.get("origin")
    const host = req.headers.get("host")
    if (origin && host) {
      try {
        const originUrl = new URL(origin)
        if (originUrl.host !== host) {
          return NextResponse.json(
            { error: "Yêu cầu bị từ chối do nguồn gốc không hợp lệ (Cross-Origin Request Blocked)" },
            { status: 403 }
          )
        }
      } catch {
        return NextResponse.json({ error: "Origin header không hợp lệ" }, { status: 400 })
      }
    }

    // 2. Extract trusted client IP (cf-connecting-ip / x-real-ip / rightmost x-forwarded-for)
    const clientIp = getClientIp(req)

    if (!checkLoginRateLimit(`admin_login:${clientIp}`)) {
      return NextResponse.json(
        { error: "Quá nhiều lần đăng nhập sai. Vui lòng thử lại sau 15 phút." },
        { status: 429 }
      )
    }

    const { username, password } = await req.json()
    const userStr = String(username || "").trim()
    const passStr = String(password || "")

    let isAuthenticated = false
    let authenticatedUser = userStr

    // 3. Priority check against database (prisma.admin)
    const dbAdmin = await prisma.admin.findUnique({
      where: { username: userStr },
    })

    if (dbAdmin) {
      if (verifyPassword(passStr, dbAdmin.passwordHash)) {
        isAuthenticated = true
        authenticatedUser = dbAdmin.username
      }
    } else {
      // 4. Fallback check against process.env credentials
      const expectedUser = process.env.ADMIN_USERNAME || "thunthin"
      const expectedPass = process.env.ADMIN_PASSWORD

      if (expectedPass) {
        const isUserValid = timingSafeEqualStr(userStr, expectedUser)
        const isPassValid = timingSafeEqualStr(passStr, expectedPass)
        if (isUserValid && isPassValid) {
          isAuthenticated = true
          authenticatedUser = expectedUser
          // Auto-persist into DB
          try {
            await prisma.admin.upsert({
              where: { username: expectedUser },
              update: { passwordHash: hashPassword(expectedPass) },
              create: { username: expectedUser, passwordHash: hashPassword(expectedPass) },
            })
          } catch {
            // Non-blocking
          }
        }
      } else if (process.env.NODE_ENV === "production") {
        console.error("FATAL: ADMIN_PASSWORD environment variable is not set. Refusing admin login in production.")
        return NextResponse.json(
          { error: "Lỗi cấu hình hệ thống: ADMIN_PASSWORD chưa được thiết lập" },
          { status: 500 }
        )
      }
    }

    if (!isAuthenticated) {
      recordSecurityEvent({
        ip: clientIp,
        severity: "medium",
        category: "login_failed",
        signalType: "suspicious_signal",
        riskDelta: 15,
        reasons: [`Đăng nhập Admin thất bại cho tài khoản "${userStr || "(trống)"}"`],
        routeTemplate: "/api/admin/auth",
        summary: `Failed admin login from ${clientIp}`,
      })
      void writeAuditLog({
        actor: userStr || "unknown",
        action: "admin.login",
        resourceType: "admin_session",
        resourceId: userStr || "unknown",
        result: "denied",
        sourceIp: clientIp,
      })
      return NextResponse.json({ error: "Sai tên đăng nhập hoặc mật khẩu" }, { status: 401 })
    }

    const tokenVersion = await getAuthTokenVersion("admin")
    const sessionJti = crypto.randomUUID()
    const token = await createAdminToken(authenticatedUser, tokenVersion, sessionJti)
    await recordAdminSession({
      jti: sessionJti,
      username: authenticatedUser,
      ip: clientIp,
      userAgent: req.headers.get("user-agent"),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    })
    void writeAuditLog({
      actor: authenticatedUser,
      action: "admin.login",
      resourceType: "admin_session",
      resourceId: sessionJti.slice(0, 12),
      result: "success",
      sourceIp: clientIp,
    })
    const cookieStore = await cookies()
    cookieStore.set("admin_token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24, // 24 hours
      path: "/",
    })

    return NextResponse.json({ success: true, username: authenticatedUser })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function DELETE() {
  const cookieStore = await cookies()
  cookieStore.delete("admin_token")
  return NextResponse.json({ success: true })
}
