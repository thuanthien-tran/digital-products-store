import { prisma, ensureDatabaseSchema } from "@/lib/db"

type RevocationRole = "admin" | "ctv"

const CACHE_TTL_MS = 5_000
const versionCache = new Map<RevocationRole, { version: number; fetchedAt: number }>()
let tableEnsured = false

async function ensureAuthRevocationTable(): Promise<void> {
  if (tableEnsured) return
  await ensureDatabaseSchema()
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "AuthTokenVersion" (
      "role" TEXT NOT NULL PRIMARY KEY,
      "version" INTEGER NOT NULL DEFAULT 1,
      "updatedAt" TEXT NOT NULL
    )
  `)
  tableEnsured = true
}

export async function getAuthTokenVersion(role: RevocationRole): Promise<number> {
  const cached = versionCache.get(role)
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.version
  }

  try {
    await ensureAuthRevocationTable()
    const rows = (await prisma.$queryRawUnsafe(
      `SELECT "version" FROM "AuthTokenVersion" WHERE "role" = ? LIMIT 1`,
      role
    )) as Array<{ version: number }>
    const version = Number(rows[0]?.version) || 1
    versionCache.set(role, { version, fetchedAt: Date.now() })
    return version
  } catch {
    return cached?.version ?? 1
  }
}

export async function bumpAuthTokenVersion(role: RevocationRole): Promise<number> {
  await ensureAuthRevocationTable()
  const current = await getAuthTokenVersion(role)
  const next = current + 1
  const nowIso = new Date().toISOString()

  await prisma.$executeRawUnsafe(
    `INSERT INTO "AuthTokenVersion" ("role", "version", "updatedAt")
     VALUES (?, ?, ?)
     ON CONFLICT("role") DO UPDATE SET
       "version" = excluded."version",
       "updatedAt" = excluded."updatedAt"`,
    role,
    next,
    nowIso
  )

  versionCache.set(role, { version: next, fetchedAt: Date.now() })
  return next
}
