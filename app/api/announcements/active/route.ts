import { NextResponse } from "next/server"
import { getActiveAnnouncements } from "@/lib/announcements"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const payload = await getActiveAnnouncements()
    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "no-store",
      },
    })
  } catch (error) {
    console.error("[GET /api/announcements/active] Error:", error)
    return NextResponse.json({ popup: null, topbar: null }, { status: 200 })
  }
}
