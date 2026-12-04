import { NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { verifyAdminRequest } from "@/lib/auth"
import { encryptSerialContent, decryptSerialContent } from "@/lib/crypto"

export async function POST(req: Request) {
  try {
    const auth = await verifyAdminRequest(req)
    if (!auth.authenticated) {
      return NextResponse.json({ error: "Unauthorized: Admin privileges required" }, { status: 401 })
    }

    const { variantId, serialsText } = await req.json()

    if (!variantId || !serialsText) {
      return NextResponse.json({ error: "Thiếu variantId hoặc nội dung serials" }, { status: 400 })
    }

    // Split text by new lines, trim and filter empty lines
    const rawLines: string[] = String(serialsText)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0)

    if (rawLines.length === 0) {
      return NextResponse.json({ error: "Không tìm thấy dòng hợp lệ" }, { status: 400 })
    }

    // Verify variant exists
    const variant = await prisma.variant.findUnique({ where: { id: variantId } })
    if (!variant) {
      return NextResponse.json({ error: "Gói sản phẩm không tồn tại" }, { status: 404 })
    }

    // Deduplicate against existing serials for this variant (including sold/defective to never re-sell same account)
    const existingRows = await prisma.serial.findMany({
      where: { variantId },
      select: { content: true },
    })
    const seen = new Set(existingRows.map((r) => decryptSerialContent(r.content).trim().toLowerCase()))

    const uniqueNew: string[] = []
    let duplicateCount = 0
    for (const line of rawLines) {
      const key = line.toLowerCase()
      if (seen.has(key)) {
        duplicateCount += 1
        continue
      }
      seen.add(key)
      uniqueNew.push(line)
    }

    if (uniqueNew.length > 0) {
      await prisma.serial.createMany({
        data: uniqueNew.map((content) => ({
          variantId,
          content: encryptSerialContent(content),
          status: "available",
        })),
      })
    }

    return NextResponse.json({
      success: true,
      count: uniqueNew.length,
      duplicateCount,
      totalInput: rawLines.length,
    })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Lỗi nạp serials"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await verifyAdminRequest(req)
    if (!auth.authenticated) {
      return NextResponse.json({ error: "Unauthorized: Admin privileges required" }, { status: 401 })
    }

    const { serialId, status } = await req.json()
    if (!serialId || (status !== "available" && status !== "defective")) {
      return NextResponse.json({ error: "Thiếu serialId hoặc trạng thái không hợp lệ" }, { status: 400 })
    }

    const existing = await prisma.serial.findUnique({ where: { id: serialId } })
    if (!existing) {
      return NextResponse.json({ error: "Serial không tồn tại" }, { status: 404 })
    }
    if (existing.status === "sold") {
      return NextResponse.json({ error: "Không thể đổi trạng thái serial đã bán" }, { status: 400 })
    }

    await prisma.serial.update({
      where: { id: serialId },
      data: { status },
    })

    return NextResponse.json({ success: true })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal server error"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await verifyAdminRequest(req)
    if (!auth.authenticated) {
      return NextResponse.json({ error: "Unauthorized: Admin privileges required" }, { status: 401 })
    }

    const { serialId } = await req.json()
    if (!serialId) {
      return NextResponse.json({ error: "Thiếu serialId" }, { status: 400 })
    }

    await prisma.serial.delete({ where: { id: serialId } })
    return NextResponse.json({ success: true })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal server error"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
