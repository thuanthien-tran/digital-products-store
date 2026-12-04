import { NextResponse } from "next/server"
import { claimNextMuseRegJob, getMuseRegPolicy, verifyWorkerSecret } from "@/lib/muse-reg-job"

export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  if (!verifyWorkerSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const [job, policy] = await Promise.all([claimNextMuseRegJob(), getMuseRegPolicy()])
  if (!job) {
    return NextResponse.json({ job: null, policy })
  }

  return NextResponse.json({ job, policy })
}
