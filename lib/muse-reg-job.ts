import { randomUUID } from "crypto"
import { prisma, ensureDatabaseSchema } from "@/lib/db"
import { timingSafeEqualStr } from "@/lib/password"

export type MuseRegJobStatus =
  | "queued"
  | "running"
  | "waiting_otp"
  | "otp_submitted"
  | "completing"
  | "completed"
  | "need_admin"
  | "failed"
  | "cancelled"

export type MuseRegJobType = "register" | "lookup_invite"
export type MuseAccountState = "created" | "existing"

export interface MuseRegJobRow {
  id: string
  orderId: string
  orderCode: string
  email: string
  packageKey: string
  hasBuff30B: boolean
  jobType: MuseRegJobType
  inviteCode: string | null
  inviteUses: string | null
  accountState: MuseAccountState | null
  status: MuseRegJobStatus
  step: string
  otpCode: string | null
  otpError: string | null
  resendRequested: boolean
  errorMessage: string | null
  workerLog: string | null
  claimedAt: string | null
  completedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface MuseWorkerStatusInfo {
  online: boolean
  workerName: string | null
  vpnCountry: string | null
  vpnIp: string | null
  lastHeartbeatAt: string | null
}

const WORKER_ONLINE_WINDOW_MS = 90_000

export function verifyWorkerSecret(req: Request): boolean {
  const configured =
    process.env.MUSE_WORKER_SECRET ||
    process.env.WORKER_SECRET_KEY ||
    process.env.ADMIN_PASSWORD ||
    ""
  if (!configured) return false
  const headerSecret =
    req.headers.get("x-worker-secret") ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    ""
  if (!headerSecret) return false
  return timingSafeEqualStr(headerSecret, configured)
}

export async function getMuseWorkerStatus(): Promise<MuseWorkerStatusInfo> {
  await ensureDatabaseSchema()
  try {
    const rows = (await prisma.$queryRawUnsafe(
      `SELECT "id", "workerName", "vpnCountry", "vpnIp", "lastHeartbeatAt" FROM "MuseWorkerStatus" WHERE "id" = 'default' LIMIT 1`
    )) as Array<{
      id: string
      workerName: string | null
      vpnCountry: string | null
      vpnIp: string | null
      lastHeartbeatAt: string | Date | null
    }>
    const row = rows[0]
    if (!row || !row.lastHeartbeatAt) {
      return {
        online: false,
        workerName: null,
        vpnCountry: null,
        vpnIp: null,
        lastHeartbeatAt: null,
      }
    }
    const ts = new Date(row.lastHeartbeatAt).getTime()
    const online = Number.isFinite(ts) && Date.now() - ts <= WORKER_ONLINE_WINDOW_MS
    return {
      online,
      workerName: row.workerName,
      vpnCountry: row.vpnCountry,
      vpnIp: row.vpnIp,
      lastHeartbeatAt: new Date(ts).toISOString(),
    }
  } catch {
    return {
      online: false,
      workerName: null,
      vpnCountry: null,
      vpnIp: null,
      lastHeartbeatAt: null,
    }
  }
}

export async function recordMuseWorkerHeartbeat(input: {
  workerName?: string | null
  vpnCountry?: string | null
  vpnIp?: string | null
}): Promise<void> {
  await ensureDatabaseSchema()
  const nowIso = new Date().toISOString()
  await prisma.$executeRawUnsafe(
    `INSERT INTO "MuseWorkerStatus" ("id", "workerName", "vpnCountry", "vpnIp", "lastHeartbeatAt")
     VALUES ('default', ?, ?, ?, ?)
     ON CONFLICT("id") DO UPDATE SET
       "workerName" = excluded."workerName",
       "vpnCountry" = excluded."vpnCountry",
       "vpnIp" = excluded."vpnIp",
       "lastHeartbeatAt" = excluded."lastHeartbeatAt"`,
    input.workerName || "muse-worker",
    input.vpnCountry || null,
    input.vpnIp || null,
    nowIso
  )
}

function normalizeJobRow(raw: Record<string, unknown>): MuseRegJobRow {
  return {
    id: String(raw.id),
    orderId: String(raw.orderId),
    orderCode: String(raw.orderCode),
    email: String(raw.email),
    packageKey: String(raw.packageKey),
    hasBuff30B: Boolean(raw.hasBuff30B),
    jobType: raw.jobType === "lookup_invite" ? "lookup_invite" : "register",
    inviteCode: raw.inviteCode ? String(raw.inviteCode) : null,
    inviteUses: raw.inviteUses ? String(raw.inviteUses) : null,
    accountState:
      raw.accountState === "created" || raw.accountState === "existing"
        ? raw.accountState
        : null,
    status: String(raw.status) as MuseRegJobStatus,
    step: String(raw.step || raw.status),
    otpCode: raw.otpCode ? String(raw.otpCode) : null,
    otpError: raw.otpError ? String(raw.otpError) : null,
    resendRequested: Boolean(raw.resendRequested),
    errorMessage: raw.errorMessage ? String(raw.errorMessage) : null,
    workerLog: raw.workerLog ? String(raw.workerLog) : null,
    claimedAt: raw.claimedAt ? new Date(String(raw.claimedAt)).toISOString() : null,
    completedAt: raw.completedAt ? new Date(String(raw.completedAt)).toISOString() : null,
    createdAt: new Date(String(raw.createdAt)).toISOString(),
    updatedAt: new Date(String(raw.updatedAt)).toISOString(),
  }
}

export async function getMuseRegJobByOrderId(orderId: string): Promise<MuseRegJobRow | null> {
  await ensureDatabaseSchema()
  try {
    const rows = (await prisma.$queryRawUnsafe(
      `SELECT * FROM "MuseRegJob" WHERE "orderId" = ? LIMIT 1`,
      orderId
    )) as Array<Record<string, unknown>>
    return rows[0] ? normalizeJobRow(rows[0]) : null
  } catch {
    return null
  }
}

export async function getMuseRegJobById(jobId: string): Promise<MuseRegJobRow | null> {
  await ensureDatabaseSchema()
  try {
    const rows = (await prisma.$queryRawUnsafe(
      `SELECT * FROM "MuseRegJob" WHERE "id" = ? LIMIT 1`,
      jobId
    )) as Array<Record<string, unknown>>
    return rows[0] ? normalizeJobRow(rows[0]) : null
  } catch {
    return null
  }
}

export async function ensureMuseRegJobForOrder(input: {
  orderId: string
  orderCode: string
  email: string
  packageKey: string
  hasBuff30B: boolean
}): Promise<MuseRegJobRow> {
  await ensureDatabaseSchema()
  const existing = await getMuseRegJobByOrderId(input.orderId)
  if (existing) return existing

  const id = `mjob_${randomUUID().replace(/-/g, "").slice(0, 16)}`
  const nowIso = new Date().toISOString()
  await prisma.$executeRawUnsafe(
    `INSERT INTO "MuseRegJob" (
       "id", "orderId", "orderCode", "email", "packageKey", "hasBuff30B",
       "status", "step", "resendRequested", "createdAt", "updatedAt"
     ) VALUES (?, ?, ?, ?, ?, ?, 'queued', 'queued', 0, ?, ?)`,
    id,
    input.orderId,
    input.orderCode,
    input.email,
    input.packageKey,
    input.hasBuff30B ? 1 : 0,
    nowIso,
    nowIso
  )

  return (await getMuseRegJobById(id))!
}

export async function claimNextMuseRegJob(): Promise<MuseRegJobRow | null> {
  await ensureDatabaseSchema()
  const nowIso = new Date().toISOString()
  const staleQueuedCutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString()
  const staleRunningCutoff = new Date(Date.now() - 12 * 60 * 1000).toISOString()

  // Auto-expire abandoned queued jobs (>15m) and stuck running jobs (>12m) so they never block live customers
  try {
    await prisma.$executeRawUnsafe(
      `UPDATE "MuseRegJob"
       SET "status" = 'cancelled', "step" = 'cancelled',
           "errorMessage" = 'Phiên chờ quá lâu (>15 phút) nên đã tự động hủy.',
           "updatedAt" = ?
       WHERE "status" = 'queued' AND "createdAt" < ?`,
      nowIso,
      staleQueuedCutoff
    )
    await prisma.$executeRawUnsafe(
      `UPDATE "MuseRegJob"
       SET "status" = 'cancelled', "step" = 'cancelled',
           "errorMessage" = 'Phiên xử lý bị treo quá 12 phút nên đã tự động giải phóng.',
           "updatedAt" = ?
       WHERE "status" IN ('running', 'otp_submitted', 'completing') AND "updatedAt" < ?`,
      nowIso,
      staleRunningCutoff
    )
  } catch {}

  // Find oldest active queued job
  const candidates = (await prisma.$queryRawUnsafe(
    `SELECT "id" FROM "MuseRegJob" WHERE "status" = 'queued' ORDER BY "createdAt" ASC LIMIT 1`
  )) as Array<{ id: string }>

  const targetId = candidates[0]?.id
  if (!targetId) return null

  const updatedCount = await prisma.$executeRawUnsafe(
    `UPDATE "MuseRegJob"
     SET "status" = 'running', "step" = 'opening_muse', "claimedAt" = ?, "updatedAt" = ?
     WHERE "id" = ? AND "status" = 'queued'`,
    nowIso,
    nowIso,
    targetId
  )

  if (!updatedCount) return null
  return getMuseRegJobById(targetId)
}

export async function updateMuseRegJob(
  jobId: string,
  patch: {
    status?: MuseRegJobStatus
    step?: string
    otpCode?: string | null
    otpError?: string | null
    resendRequested?: boolean
    errorMessage?: string | null
    workerLog?: string | null
    completedAt?: string | null
    inviteCode?: string | null
    inviteUses?: string | null
    accountState?: MuseAccountState | null
  }
): Promise<MuseRegJobRow | null> {
  await ensureDatabaseSchema()
  const sets: string[] = [`"updatedAt" = ?`]
  const params: unknown[] = [new Date().toISOString()]

  if (patch.status !== undefined) {
    sets.push(`"status" = ?`)
    params.push(patch.status)
  }
  if (patch.step !== undefined) {
    sets.push(`"step" = ?`)
    params.push(patch.step)
  }
  if (patch.otpCode !== undefined) {
    sets.push(`"otpCode" = ?`)
    params.push(patch.otpCode)
  }
  if (patch.otpError !== undefined) {
    sets.push(`"otpError" = ?`)
    params.push(patch.otpError)
  }
  if (patch.resendRequested !== undefined) {
    sets.push(`"resendRequested" = ?`)
    params.push(patch.resendRequested ? 1 : 0)
  }
  if (patch.errorMessage !== undefined) {
    sets.push(`"errorMessage" = ?`)
    params.push(patch.errorMessage)
  }
  if (patch.workerLog !== undefined) {
    sets.push(`"workerLog" = ?`)
    params.push(patch.workerLog)
  }
  if (patch.completedAt !== undefined) {
    sets.push(`"completedAt" = ?`)
    params.push(patch.completedAt)
  }
  if (patch.inviteCode !== undefined) {
    sets.push(`"inviteCode" = ?`)
    params.push(patch.inviteCode)
  }
  if (patch.inviteUses !== undefined) {
    sets.push(`"inviteUses" = ?`)
    params.push(patch.inviteUses)
  }
  if (patch.accountState !== undefined) {
    sets.push(`"accountState" = ?`)
    params.push(patch.accountState)
  }

  params.push(jobId)
  await prisma.$executeRawUnsafe(
    `UPDATE "MuseRegJob" SET ${sets.join(", ")} WHERE "id" = ?`,
    ...params
  )
  return getMuseRegJobById(jobId)
}

export async function cancelActiveMuseRegJobsForEmail(email: string): Promise<void> {
  await ensureDatabaseSchema()
  const cleanEmail = email.trim().toLowerCase()
  if (!cleanEmail) return
  const nowIso = new Date().toISOString()
  await prisma.$executeRawUnsafe(
    `UPDATE "MuseRegJob"
     SET "status" = 'cancelled', "step" = 'cancelled', "errorMessage" = 'Đã hủy do tạo phiên mới', "updatedAt" = ?
     WHERE LOWER("email") = ? AND "status" IN ('queued', 'running', 'waiting_otp')`,
    nowIso,
    cleanEmail
  )
}

export async function createMuseInviteLookupJob(email: string): Promise<MuseRegJobRow> {
  await ensureDatabaseSchema()
  const cleanEmail = email.trim().toLowerCase()
  await cancelActiveMuseRegJobsForEmail(cleanEmail)

  const id = `mlook_${randomUUID().replace(/-/g, "").slice(0, 14)}`
  const orderId = `lookup_${randomUUID().replace(/-/g, "").slice(0, 14)}`
  const nowIso = new Date().toISOString()

  await prisma.$executeRawUnsafe(
    `INSERT INTO "MuseRegJob" (
       "id", "orderId", "orderCode", "email", "packageKey", "hasBuff30B",
       "jobType", "status", "step", "resendRequested", "createdAt", "updatedAt"
     ) VALUES (?, ?, 'TRA_CUU', ?, 'lookup_invite', 0, 'lookup_invite', 'queued', 'queued', 0, ?, ?)`,
    id,
    orderId,
    cleanEmail,
    nowIso,
    nowIso
  )

  return (await getMuseRegJobById(id))!
}

export async function listRecentMuseInviteLookups(limit = 10): Promise<MuseRegJobRow[]> {
  await ensureDatabaseSchema()
  try {
    const rows = (await prisma.$queryRawUnsafe(
      `SELECT * FROM "MuseRegJob" WHERE "jobType" = 'lookup_invite' ORDER BY "createdAt" DESC LIMIT ?`,
      limit
    )) as Array<Record<string, unknown>>
    return rows.map(normalizeJobRow)
  } catch {
    return []
  }
}

export type MuseMetaLinkedAction = "warn_stop" | "create_new" | "continue"

export interface MuseRegPolicy {
  metaLinkedWarningEnabled: boolean
  metaLinkedThreshold: number
  metaLinkedAction: MuseMetaLinkedAction
  metaLinkedWarningText: string
  blockDisposableEmail: boolean
}

export const DEFAULT_MUSE_REG_POLICY: MuseRegPolicy = {
  metaLinkedWarningEnabled: true,
  metaLinkedThreshold: 1,
  metaLinkedAction: "warn_stop",
  metaLinkedWarningText:
    "Phát hiện Gmail này đang liên kết với {count} tài khoản Meta (Facebook/Instagram/Threads...). Vui lòng dùng Gmail trắng thông tin chưa liên kết để tránh rủi ro bị khóa tài khoản!",
  blockDisposableEmail: true,
}

let policyTableEnsured = false

async function ensureMuseRegPolicyTable(): Promise<void> {
  if (policyTableEnsured) return
  await ensureDatabaseSchema()
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "MuseRegPolicy" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "metaLinkedWarningEnabled" INTEGER NOT NULL DEFAULT 1,
      "metaLinkedThreshold" INTEGER NOT NULL DEFAULT 1,
      "metaLinkedAction" TEXT NOT NULL DEFAULT 'warn_stop',
      "metaLinkedWarningText" TEXT NOT NULL,
      "blockDisposableEmail" INTEGER NOT NULL DEFAULT 1,
      "updatedAt" TEXT NOT NULL
    )
  `)
  policyTableEnsured = true
}

export async function getMuseRegPolicy(): Promise<MuseRegPolicy> {
  try {
    await ensureMuseRegPolicyTable()
    const rows = (await prisma.$queryRawUnsafe(
      `SELECT * FROM "MuseRegPolicy" WHERE "id" = 'default' LIMIT 1`
    )) as Array<Record<string, unknown>>
    const r = rows[0]
    if (!r) return { ...DEFAULT_MUSE_REG_POLICY }
    const actionRaw = String(r.metaLinkedAction || "warn_stop")
    const metaLinkedAction: MuseMetaLinkedAction =
      actionRaw === "create_new" || actionRaw === "continue" ? actionRaw : "warn_stop"
    const thresholdNum = Number(r.metaLinkedThreshold)
    return {
      metaLinkedWarningEnabled: r.metaLinkedWarningEnabled !== 0 && r.metaLinkedWarningEnabled !== false,
      metaLinkedThreshold:
        Number.isFinite(thresholdNum) && thresholdNum >= 1 ? Math.min(20, Math.floor(thresholdNum)) : 1,
      metaLinkedAction,
      metaLinkedWarningText:
        typeof r.metaLinkedWarningText === "string" && r.metaLinkedWarningText.trim()
          ? r.metaLinkedWarningText.trim()
          : DEFAULT_MUSE_REG_POLICY.metaLinkedWarningText,
      blockDisposableEmail: r.blockDisposableEmail !== 0 && r.blockDisposableEmail !== false,
    }
  } catch {
    return { ...DEFAULT_MUSE_REG_POLICY }
  }
}

export async function saveMuseRegPolicy(input: Partial<MuseRegPolicy>): Promise<MuseRegPolicy> {
  await ensureMuseRegPolicyTable()
  const current = await getMuseRegPolicy()
  const nextAction: MuseMetaLinkedAction =
    input.metaLinkedAction === "create_new" ||
    input.metaLinkedAction === "continue" ||
    input.metaLinkedAction === "warn_stop"
      ? input.metaLinkedAction
      : current.metaLinkedAction
  const thresholdRaw = Number(input.metaLinkedThreshold)
  const next: MuseRegPolicy = {
    metaLinkedWarningEnabled:
      typeof input.metaLinkedWarningEnabled === "boolean"
        ? input.metaLinkedWarningEnabled
        : current.metaLinkedWarningEnabled,
    metaLinkedThreshold:
      Number.isFinite(thresholdRaw) && thresholdRaw >= 1
        ? Math.min(20, Math.floor(thresholdRaw))
        : current.metaLinkedThreshold,
    metaLinkedAction: nextAction,
    metaLinkedWarningText:
      typeof input.metaLinkedWarningText === "string" && input.metaLinkedWarningText.trim()
        ? input.metaLinkedWarningText.trim().slice(0, 600)
        : current.metaLinkedWarningText,
    blockDisposableEmail:
      typeof input.blockDisposableEmail === "boolean"
        ? input.blockDisposableEmail
        : current.blockDisposableEmail,
  }

  const nowIso = new Date().toISOString()
  await prisma.$executeRawUnsafe(
    `INSERT INTO "MuseRegPolicy" (
       "id", "metaLinkedWarningEnabled", "metaLinkedThreshold",
       "metaLinkedAction", "metaLinkedWarningText", "blockDisposableEmail", "updatedAt"
     ) VALUES ('default', ?, ?, ?, ?, ?, ?)
     ON CONFLICT("id") DO UPDATE SET
       "metaLinkedWarningEnabled" = excluded."metaLinkedWarningEnabled",
       "metaLinkedThreshold" = excluded."metaLinkedThreshold",
       "metaLinkedAction" = excluded."metaLinkedAction",
       "metaLinkedWarningText" = excluded."metaLinkedWarningText",
       "blockDisposableEmail" = excluded."blockDisposableEmail",
       "updatedAt" = excluded."updatedAt"`,
    next.metaLinkedWarningEnabled ? 1 : 0,
    next.metaLinkedThreshold,
    next.metaLinkedAction,
    next.metaLinkedWarningText,
    next.blockDisposableEmail ? 1 : 0,
    nowIso
  )

  return next
}
