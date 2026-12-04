import { NextResponse } from "next/server"
import { verifyAdminRequest } from "@/lib/auth"
import { getMuseRegPolicy, saveMuseRegPolicy } from "@/lib/muse-reg-job"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const auth = await verifyAdminRequest(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const policy = await getMuseRegPolicy()
  return NextResponse.json({ success: true, policy })
}

export async function PUT(req: Request) {
  const auth = await verifyAdminRequest(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const body = await req.json().catch(() => ({}))
  const policy = await saveMuseRegPolicy({
    metaLinkedWarningEnabled:
      typeof body.metaLinkedWarningEnabled === "boolean"
        ? body.metaLinkedWarningEnabled
        : undefined,
    metaLinkedThreshold:
      body.metaLinkedThreshold !== undefined ? Number(body.metaLinkedThreshold) : undefined,
    metaLinkedAction:
      typeof body.metaLinkedAction === "string"
        ? (body.metaLinkedAction as "warn_stop" | "create_new" | "continue")
        : undefined,
    metaLinkedWarningText:
      typeof body.metaLinkedWarningText === "string" ? body.metaLinkedWarningText : undefined,
    blockDisposableEmail:
      typeof body.blockDisposableEmail === "boolean" ? body.blockDisposableEmail : undefined,
  })

  return NextResponse.json({ success: true, policy })
}
