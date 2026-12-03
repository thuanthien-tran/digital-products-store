import { NextResponse } from "next/server"
import { verifyWorkerSecret } from "@/lib/muse-reg-job"
import { listMuseVpnConfigs, updateMuseVpnConfig } from "@/lib/muse-vpn-config"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  if (!verifyWorkerSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const configs = await listMuseVpnConfigs({
    includeConfigText: true,
    onlyActive: true,
  })
  return NextResponse.json({ configs })
}

export async function POST(req: Request) {
  if (!verifyWorkerSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const body = await req.json().catch(() => ({}))
  const id = typeof body.id === "string" ? body.id.trim() : ""
  if (!id) {
    return NextResponse.json({ error: "Missing config id" }, { status: 400 })
  }

  const status =
    body.status === "overloaded" || body.status === "error" ? body.status : "ready"
  const lastError =
    typeof body.lastError === "string" ? body.lastError : status === "ready" ? null : undefined

  const updated = await updateMuseVpnConfig(id, {
    status,
    lastError,
    lastUsedAt: new Date().toISOString(),
  })

  return NextResponse.json({ ok: true, config: updated })
}
