import { randomUUID } from "crypto"
import fs from "fs"
import path from "path"
import { prisma, ensureDatabaseSchema } from "@/lib/db"

export interface MuseVpnConfigItem {
  id: string
  name: string
  endpoint: string | null
  isActive: boolean
  status: string
  lastError: string | null
  lastUsedAt: string | null
  createdAt: string
  updatedAt: string
  configText?: string
}

export function validateAndExtractWireguard(rawText: string): {
  valid: boolean
  error?: string
  endpoint?: string | null
  commentLabel?: string | null
} {
  const text = (rawText || "").trim()
  if (!text.includes("[Interface]") || !text.includes("[Peer]")) {
    return {
      valid: false,
      error: "File cấu hình phải chứa đủ mục [Interface] và [Peer] chuẩn WireGuard.",
    }
  }
  if (!/PrivateKey\s*=\s*\S+/i.test(text)) {
    return { valid: false, error: "Thiếu dòng PrivateKey trong cấu hình WireGuard." }
  }
  if (!/PublicKey\s*=\s*\S+/i.test(text)) {
    return { valid: false, error: "Thiếu dòng PublicKey trong cấu hình WireGuard." }
  }
  const epMatch = text.match(/^Endpoint\s*=\s*([^\r\n#]+)/im)
  const endpoint = epMatch ? epMatch[1].trim() : null
  if (!endpoint) {
    return { valid: false, error: "Thiếu dòng Endpoint (IP:Port) trong cấu hình WireGuard." }
  }

  const commentMatch = text.match(/^\s*#\s*(CA[^\r\n]*)/im)
  const commentLabel = commentMatch ? commentMatch[1].trim() : null

  return { valid: true, endpoint, commentLabel }
}

function normalizeRow(raw: Record<string, unknown>, includeText: boolean): MuseVpnConfigItem {
  const item: MuseVpnConfigItem = {
    id: String(raw.id),
    name: String(raw.name),
    endpoint: raw.endpoint ? String(raw.endpoint) : null,
    isActive: Boolean(raw.isActive),
    status: String(raw.status || "ready"),
    lastError: raw.lastError ? String(raw.lastError) : null,
    lastUsedAt: raw.lastUsedAt ? new Date(String(raw.lastUsedAt)).toISOString() : null,
    createdAt: new Date(String(raw.createdAt)).toISOString(),
    updatedAt: new Date(String(raw.updatedAt)).toISOString(),
  }
  if (includeText && raw.configText) {
    item.configText = String(raw.configText)
  }
  return item
}

async function seedFromLocalVpnCaIfEmpty() {
  try {
    const countRows = (await prisma.$queryRawUnsafe(
      `SELECT COUNT(*) as cnt FROM "MuseVpnConfig"`
    )) as Array<{ cnt: number | bigint }>
    const cnt = Number(countRows[0]?.cnt ?? 0)
    if (cnt > 0) return

    const vpnDir = path.join(process.cwd(), "workers", "muse-registrar", "vpn_ca")
    if (!fs.existsSync(vpnDir)) return

    const files = fs.readdirSync(vpnDir).filter((f) => f.toLowerCase().endsWith(".conf"))
    for (const file of files) {
      const content = fs.readFileSync(path.join(vpnDir, file), "utf8")
      const check = validateAndExtractWireguard(content)
      if (!check.valid) continue
      const id = `mvpn_${randomUUID().replace(/-/g, "").slice(0, 14)}`
      const nowIso = new Date().toISOString()
      await prisma.$executeRawUnsafe(
        `INSERT INTO "MuseVpnConfig" ("id", "name", "configText", "endpoint", "isActive", "status", "createdAt", "updatedAt")
         VALUES (?, ?, ?, ?, 1, 'ready', ?, ?)`,
        id,
        file,
        content,
        check.endpoint || null,
        nowIso,
        nowIso
      )
    }
  } catch {
    // non-fatal
  }
}

export async function listMuseVpnConfigs(options?: {
  includeConfigText?: boolean
  onlyActive?: boolean
}): Promise<MuseVpnConfigItem[]> {
  await ensureDatabaseSchema()
  await seedFromLocalVpnCaIfEmpty()

  // Auto-recover overloaded/error VPN configs after 15 minutes so Admin never needs manual resets
  try {
    const recoverCutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString()
    await prisma.$executeRawUnsafe(
      `UPDATE "MuseVpnConfig"
       SET "status" = 'ready', "lastError" = NULL, "updatedAt" = ?
       WHERE "status" != 'ready' AND ("lastUsedAt" IS NULL OR "lastUsedAt" < ?)`,
      new Date().toISOString(),
      recoverCutoff
    )
  } catch {}

  const includeText = Boolean(options?.includeConfigText)
  const whereClause = options?.onlyActive ? `WHERE "isActive" = 1` : ""
  const rows = (await prisma.$queryRawUnsafe(
    `SELECT * FROM "MuseVpnConfig" ${whereClause}
     ORDER BY CASE WHEN "status" = 'ready' THEN 0 ELSE 1 END,
              COALESCE("lastUsedAt", '1970-01-01T00:00:00.000Z') ASC,
              "createdAt" DESC`
  )) as Array<Record<string, unknown>>

  return rows.map((r) => normalizeRow(r, includeText))
}

export async function createMuseVpnConfig(input: {
  name?: string
  configText: string
}): Promise<MuseVpnConfigItem> {
  await ensureDatabaseSchema()
  const check = validateAndExtractWireguard(input.configText)
  if (!check.valid) {
    throw new Error(check.error || "Cấu hình WireGuard không hợp lệ.")
  }

  const finalName =
    (input.name || "").trim() || check.commentLabel || `vpn-${Date.now().toString().slice(-5)}.conf`
  const id = `mvpn_${randomUUID().replace(/-/g, "").slice(0, 14)}`
  const nowIso = new Date().toISOString()

  await prisma.$executeRawUnsafe(
    `INSERT INTO "MuseVpnConfig" ("id", "name", "configText", "endpoint", "isActive", "status", "createdAt", "updatedAt")
     VALUES (?, ?, ?, ?, 1, 'ready', ?, ?)`,
    id,
    finalName,
    input.configText.trim(),
    check.endpoint || null,
    nowIso,
    nowIso
  )

  const rows = (await prisma.$queryRawUnsafe(
    `SELECT * FROM "MuseVpnConfig" WHERE "id" = ? LIMIT 1`,
    id
  )) as Array<Record<string, unknown>>
  return normalizeRow(rows[0], false)
}

export async function updateMuseVpnConfig(
  id: string,
  patch: {
    name?: string
    configText?: string
    isActive?: boolean
    status?: "ready" | "overloaded" | "error"
    lastError?: string | null
    lastUsedAt?: string | null
  }
): Promise<MuseVpnConfigItem | null> {
  await ensureDatabaseSchema()
  const sets: string[] = [`"updatedAt" = ?`]
  const params: unknown[] = [new Date().toISOString()]

  if (patch.name !== undefined) {
    sets.push(`"name" = ?`)
    params.push(patch.name.trim())
  }
  if (patch.configText !== undefined) {
    const check = validateAndExtractWireguard(patch.configText)
    if (!check.valid) {
      throw new Error(check.error || "Cấu hình WireGuard không hợp lệ.")
    }
    sets.push(`"configText" = ?`, `"endpoint" = ?`)
    params.push(patch.configText.trim(), check.endpoint || null)
  }
  if (patch.isActive !== undefined) {
    sets.push(`"isActive" = ?`)
    params.push(patch.isActive ? 1 : 0)
  }
  if (patch.status !== undefined) {
    sets.push(`"status" = ?`)
    params.push(patch.status)
  }
  if (patch.lastError !== undefined) {
    sets.push(`"lastError" = ?`)
    params.push(patch.lastError)
  }
  if (patch.lastUsedAt !== undefined) {
    sets.push(`"lastUsedAt" = ?`)
    params.push(patch.lastUsedAt)
  }

  params.push(id)
  await prisma.$executeRawUnsafe(
    `UPDATE "MuseVpnConfig" SET ${sets.join(", ")} WHERE "id" = ?`,
    ...params
  )

  const rows = (await prisma.$queryRawUnsafe(
    `SELECT * FROM "MuseVpnConfig" WHERE "id" = ? LIMIT 1`,
    id
  )) as Array<Record<string, unknown>>
  return rows[0] ? normalizeRow(rows[0], false) : null
}

export async function deleteMuseVpnConfig(id: string): Promise<void> {
  await ensureDatabaseSchema()
  await prisma.$executeRawUnsafe(`DELETE FROM "MuseVpnConfig" WHERE "id" = ?`, id)
}
