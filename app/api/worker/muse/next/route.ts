import { NextResponse } from "next/server"
import { claimNextMuseRegJob, verifyWorkerSecret } from "@/lib/muse-reg-job"

export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  if (!verifyWorkerSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const job = await claimNextMuseRegJob()
  if (!job) {
    return NextResponse.json({ job: null })
  }

  return NextResponse.json({ job })
}
