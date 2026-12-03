import { NextResponse } from "next/server"
import { verifyAdminRequest } from "@/lib/auth"
import {
  createMuseVpnConfig,
  deleteMuseVpnConfig,
  listMuseVpnConfigs,
  updateMuseVpnConfig,
} from "@/lib/muse-vpn-config"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const auth = await verifyAdminRequest(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const configs = await listMuseVpnConfigs({ includeConfigText: false })
    return NextResponse.json({ success: true, configs })
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Lỗi đọc danh sách VPN config"
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

export async function POST(req: Request) {
  const auth = await verifyAdminRequest(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const body = await req.json()
    const items = Array.isArray(body.configs)
      ? body.configs
      : [{ name: body.name, configText: body.configText }]

    const created = []
    for (const item of items) {
      const configText = typeof item?.configText === "string" ? item.configText : ""
      if (!configText.trim()) continue
      const saved = await createMuseVpnConfig({
        name: typeof item?.name === "string" ? item.name : undefined,
        configText,
      })
      created.push(saved)
    }

    if (created.length === 0) {
      return NextResponse.json(
        { error: "Vui lòng chọn file .conf hoặc dán nội dung cấu hình WireGuard hợp lệ." },
        { status: 400 }
      )
    }

    const configs = await listMuseVpnConfigs({ includeConfigText: false })
    return NextResponse.json({ success: true, createdCount: created.length, configs })
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Lỗi thêm VPN config"
    return NextResponse.json({ error: msg }, { status: 400 })
  }
}

export async function PATCH(req: Request) {
  const auth = await verifyAdminRequest(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const body = await req.json()
    const id = typeof body.id === "string" ? body.id.trim() : ""
    if (!id) {
      return NextResponse.json({ error: "Thiếu ID cấu hình VPN" }, { status: 400 })
    }

    const updated = await updateMuseVpnConfig(id, {
      name: typeof body.name === "string" ? body.name : undefined,
      configText: typeof body.configText === "string" ? body.configText : undefined,
      isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
      status:
        body.status === "ready" || body.status === "overloaded" || body.status === "error"
          ? body.status
          : undefined,
      lastError: body.lastError !== undefined ? body.lastError : undefined,
    })

    if (!updated) {
      return NextResponse.json({ error: "Không tìm thấy cấu hình VPN" }, { status: 404 })
    }

    const configs = await listMuseVpnConfigs({ includeConfigText: false })
    return NextResponse.json({ success: true, configs })
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Lỗi cập nhật VPN config"
    return NextResponse.json({ error: msg }, { status: 400 })
  }
}

export async function DELETE(req: Request) {
  const auth = await verifyAdminRequest(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const { searchParams } = new URL(req.url)
    const id = searchParams.get("id")?.trim() || ""
    if (!id) {
      return NextResponse.json({ error: "Thiếu ID cấu hình VPN" }, { status: 400 })
    }
    await deleteMuseVpnConfig(id)
    const configs = await listMuseVpnConfigs({ includeConfigText: false })
    return NextResponse.json({ success: true, configs })
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Lỗi xóa VPN config"
    return NextResponse.json({ error: msg }, { status: 400 })
  }
}
