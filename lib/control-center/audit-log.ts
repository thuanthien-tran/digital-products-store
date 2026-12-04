import crypto from "node:crypto"
import { prisma } from "@/lib/db"
import { ensureControlCenterCoreTables } from "./core-db"

const REDACT_KEYS = /password|secret|token|apikey|api_key|otp|privatekey|serial|cookie|authorization/i
const GENESIS_HASH = "0".repeat(64)

let auditWriteChain: Promise<unknown> = Promise.resolve()

function redactValue(val: unknown, depth = 0): unknown {
  if (depth > 5 || val === null || val === undefined) return val
  if (typeof val === "string") return val.length > 500 ? `${val.slice(0, 500)}…` : val
  if (typeof val !== "object") return val
  if (Array.isArray(val)) return val.slice(0, 50).map((item) => redactValue(item, depth + 1))

  const out: Record<string, unknown> = {}
  for (const key of Object.keys(val as Record<string, unknown>).sort()) {
    if (REDACT_KEYS.test(key)) {
      out[key] = "[REDACTED]"
    } else {
      out[key] = redactValue((val as Record<string, unknown>)[key], depth + 1)
    }
  }
  return out
}

function canonicalStringify(val: unknown): string | null {
  if (val === undefined || val === null) return null
  return JSON.stringify(redactValue(val))
}

function computeAuditEntryHash(fields: {
  seq: number
  prevHash: string
  actor: string
  action: string
  resourceType: string
  resourceId: string
  result: string
  sourceIp: string
  correlationId: string
  beforeJson: string | null
  afterJson: string | null
  createdAt: string
}): string {
  const canonicalPayload = JSON.stringify([
    fields.seq,
    fields.prevHash,
    fields.actor,
    fields.action,
    fields.resourceType,
    fields.resourceId,
    fields.result,
    fields.sourceIp,
    fields.correlationId,
    fields.beforeJson ?? "",
    fields.afterJson ?? "",
    fields.createdAt,
  ])
  return crypto.createHash("sha256").update(canonicalPayload).digest("hex")
}

export interface WriteAuditLogInput {
  actor: string
  action: string
  resourceType: string
  resourceId: string
  result?: "success" | "denied" | "failed"
  sourceIp: string
  correlationId?: string
  before?: unknown
  after?: unknown
}

export interface AuditLogRow {
  id: string
  seq: number
  actor: string
  action: string
  resourceType: string
  resourceId: string
  result: string
  sourceIp: string
  correlationId: string
  beforeJson: string | null
  afterJson: string | null
  prevHash: string
  entryHash: string
  createdAt: string
}

/**
 * Writes a durable, hash-chained audit record directly to store.db.
 * Serialized via an async mutex to guarantee strictly monotonic seq without hash-chain forks.
 */
export function writeAuditLog(input: WriteAuditLogInput): Promise<AuditLogRow | null> {
  const task = auditWriteChain.then(async (): Promise<AuditLogRow | null> => {
    try {
      await ensureControlCenterCoreTables()
      const lastRows = (await prisma.$queryRawUnsafe(
        `SELECT "seq", "entryHash" FROM "CC_AuditLog" ORDER BY "seq" DESC LIMIT 1`
      )) as Array<{ seq: number; entryHash: string }>

      const seq = (Number(lastRows[0]?.seq) || 0) + 1
      const prevHash = lastRows[0]?.entryHash || GENESIS_HASH
      const id = `aud_${crypto.randomBytes(10).toString("hex")}`
      const createdAt = new Date().toISOString()
      const correlationId = input.correlationId || `cor_${crypto.randomBytes(6).toString("hex")}`
      const result = input.result || "success"
      const beforeJson = canonicalStringify(input.before)
      const afterJson = canonicalStringify(input.after)

      const entryHash = computeAuditEntryHash({
        seq,
        prevHash,
        actor: input.actor,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        result,
        sourceIp: input.sourceIp,
        correlationId,
        beforeJson,
        afterJson,
        createdAt,
      })

      await prisma.$executeRawUnsafe(
        `INSERT INTO "CC_AuditLog" (
           "id", "seq", "actor", "action", "resourceType", "resourceId",
           "result", "sourceIp", "correlationId", "beforeJson", "afterJson",
           "prevHash", "entryHash", "createdAt"
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        seq,
        input.actor,
        input.action,
        input.resourceType,
        input.resourceId,
        result,
        input.sourceIp,
        correlationId,
        beforeJson,
        afterJson,
        prevHash,
        entryHash,
        createdAt
      )

      return {
        id,
        seq,
        actor: input.actor,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        result,
        sourceIp: input.sourceIp,
        correlationId,
        beforeJson,
        afterJson,
        prevHash,
        entryHash,
        createdAt,
      }
    } catch (err) {
      console.error("[ControlCenter AuditLog Write Error]:", err)
      return null
    }
  })

  auditWriteChain = task.catch(() => {})
  return task
}

export async function listAuditLogs(options?: {
  actor?: string
  action?: string
  page?: number
  limit?: number
}): Promise<{ rows: AuditLogRow[]; total: number }> {
  await ensureControlCenterCoreTables()
  const limit = Math.max(1, Math.min(100, Number(options?.limit) || 30))
  const page = Math.max(1, Number(options?.page) || 1)
  const offset = (page - 1) * limit

  const clauses: string[] = []
  const params: unknown[] = []
  if (options?.actor?.trim()) {
    clauses.push(`"actor" LIKE ?`)
    params.push(`%${options.actor.trim()}%`)
  }
  if (options?.action?.trim()) {
    clauses.push(`"action" LIKE ?`)
    params.push(`%${options.action.trim()}%`)
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : ""

  const countRows = (await prisma.$queryRawUnsafe(
    `SELECT COUNT(*) AS cnt FROM "CC_AuditLog" ${whereSql}`,
    ...params
  )) as Array<{ cnt: number | bigint }>
  const total = Number(countRows[0]?.cnt || 0)

  const rows = (await prisma.$queryRawUnsafe(
    `SELECT * FROM "CC_AuditLog" ${whereSql} ORDER BY "seq" DESC LIMIT ? OFFSET ?`,
    ...params,
    limit,
    offset
  )) as AuditLogRow[]

  return { rows, total }
}

export async function verifyAuditLogChain(maxRows = 500): Promise<{
  valid: boolean
  checkedCount: number
  brokenAtSeq: number | null
  latestSeq: number
  latestHash: string | null
}> {
  await ensureControlCenterCoreTables()
  const rows = (await prisma.$queryRawUnsafe(
    `SELECT * FROM "CC_AuditLog" ORDER BY "seq" ASC LIMIT ?`,
    maxRows
  )) as AuditLogRow[]

  if (rows.length === 0) {
    return { valid: true, checkedCount: 0, brokenAtSeq: null, latestSeq: 0, latestHash: null }
  }

  let expectedPrevHash = rows[0].seq === 1 ? GENESIS_HASH : rows[0].prevHash
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    if (i > 0 && r.prevHash !== expectedPrevHash) {
      return {
        valid: false,
        checkedCount: i + 1,
        brokenAtSeq: r.seq,
        latestSeq: rows[rows.length - 1].seq,
        latestHash: rows[rows.length - 1].entryHash,
      }
    }
    const recomputed = computeAuditEntryHash({
      seq: Number(r.seq),
      prevHash: r.prevHash,
      actor: r.actor,
      action: r.action,
      resourceType: r.resourceType,
      resourceId: r.resourceId,
      result: r.result,
      sourceIp: r.sourceIp,
      correlationId: r.correlationId,
      beforeJson: r.beforeJson,
      afterJson: r.afterJson,
      createdAt: r.createdAt,
    })
    if (recomputed !== r.entryHash) {
      return {
        valid: false,
        checkedCount: i + 1,
        brokenAtSeq: r.seq,
        latestSeq: rows[rows.length - 1].seq,
        latestHash: rows[rows.length - 1].entryHash,
      }
    }
    expectedPrevHash = r.entryHash
  }

  return {
    valid: true,
    checkedCount: rows.length,
    brokenAtSeq: null,
    latestSeq: rows[rows.length - 1].seq,
    latestHash: rows[rows.length - 1].entryHash,
  }
}
