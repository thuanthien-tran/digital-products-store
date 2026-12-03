import { NextResponse } from "next/server"
import { recordMuseWorkerHeartbeat, verifyWorkerSecret } from "@/lib/muse-reg-job"

export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  if (!verifyWorkerSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const body = await req.json().catch(() => ({}))
  await recordMuseWorkerHeartbeat({
    workerName: typeof body.workerName === "string" ? body.workerName : "muse-worker",
    vpnCountry: typeof body.vpnCountry === "string" ? body.vpnCountry : null,
    vpnIp: typeof body.vpnIp === "string" ? body.vpnIp : null,
  })

  return NextResponse.json({ ok: true, serverTime: new Date().toISOString() })
}
