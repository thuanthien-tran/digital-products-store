import { NextRequest, NextResponse } from "next/server"
import { verifyAdminRequest } from "@/lib/auth"
import { prisma } from "@/lib/db"
import {
  ensureAnnouncementTable,
  invalidateAnnouncementCache,
  serializeAnnouncement,
  validateAnnouncementInput,
} from "@/lib/announcements"

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: "Yêu cầu đăng nhập quản trị viên" }, { status: 401 })
  }

  try {
    await ensureAnnouncementTable()
    const rows = await prisma.systemAnnouncement.findMany({
      orderBy: [{ isActive: "desc" }, { priority: "desc" }, { updatedAt: "desc" }],
    })
    const now = new Date()
    return NextResponse.json({
      announcements: rows.map((r) => serializeAnnouncement(r, now)),
      serverNow: now.toISOString(),
    })
  } catch (error) {
    console.error("[GET /api/admin/announcements] Error:", error)
    return NextResponse.json({ error: "Không thể tải danh sách thông báo" }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: "Yêu cầu đăng nhập quản trị viên" }, { status: 401 })
  }

  try {
    await ensureAnnouncementTable()
    const body = await req.json()
    const parsed = validateAnnouncementInput(body)
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 })
    }

    const created = await prisma.systemAnnouncement.create({
      data: parsed.data,
    })

    invalidateAnnouncementCache()
    return NextResponse.json({ announcement: serializeAnnouncement(created) }, { status: 201 })
  } catch (error) {
    console.error("[POST /api/admin/announcements] Error:", error)
    return NextResponse.json({ error: "Không thể tạo thông báo mới" }, { status: 500 })
  }
}
