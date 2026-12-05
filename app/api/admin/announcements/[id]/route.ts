import { NextRequest, NextResponse } from "next/server"
import { verifyAdminRequest } from "@/lib/auth"
import { prisma } from "@/lib/db"
import {
  ensureAnnouncementTable,
  invalidateAnnouncementCache,
  serializeAnnouncement,
  validateAnnouncementInput,
} from "@/lib/announcements"

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await verifyAdminRequest(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: "Yêu cầu đăng nhập quản trị viên" }, { status: 401 })
  }

  try {
    await ensureAnnouncementTable()
    const { id } = await context.params
    const existing = await prisma.systemAnnouncement.findUnique({ where: { id } })
    if (!existing) {
      return NextResponse.json({ error: "Không tìm thấy thông báo" }, { status: 404 })
    }

    const body = await req.json()

    // Quick toggle or bumpVersion-only mode
    if (body?.quickAction === "toggle") {
      const updated = await prisma.systemAnnouncement.update({
        where: { id },
        data: { isActive: !existing.isActive },
      })
      invalidateAnnouncementCache()
      return NextResponse.json({ announcement: serializeAnnouncement(updated) })
    }

    if (body?.quickAction === "bumpVersion") {
      const updated = await prisma.systemAnnouncement.update({
        where: { id },
        data: { version: existing.version + 1 },
      })
      invalidateAnnouncementCache()
      return NextResponse.json({ announcement: serializeAnnouncement(updated) })
    }

    const parsed = validateAnnouncementInput(body)
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 })
    }

    const bumpVersion = Boolean(body?.bumpVersion)

    const updated = await prisma.systemAnnouncement.update({
      where: { id },
      data: {
        ...parsed.data,
        ...(bumpVersion ? { version: existing.version + 1 } : {}),
      },
    })

    invalidateAnnouncementCache()
    return NextResponse.json({ announcement: serializeAnnouncement(updated) })
  } catch (error) {
    console.error("[PATCH /api/admin/announcements/:id] Error:", error)
    return NextResponse.json({ error: "Không thể cập nhật thông báo" }, { status: 500 })
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await verifyAdminRequest(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: "Yêu cầu đăng nhập quản trị viên" }, { status: 401 })
  }

  try {
    await ensureAnnouncementTable()
    const { id } = await context.params
    const existing = await prisma.systemAnnouncement.findUnique({ where: { id } })
    if (!existing) {
      return NextResponse.json({ error: "Không tìm thấy thông báo" }, { status: 404 })
    }

    await prisma.systemAnnouncement.delete({ where: { id } })
    invalidateAnnouncementCache()
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error("[DELETE /api/admin/announcements/:id] Error:", error)
    return NextResponse.json({ error: "Không thể xóa thông báo" }, { status: 500 })
  }
}
