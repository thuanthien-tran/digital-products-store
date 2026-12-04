import { prisma, ensureDatabaseSchema } from "@/lib/db"

let coreTablesEnsured = false

export async function ensureControlCenterCoreTables(): Promise<void> {
  if (coreTablesEnsured) return
  await ensureDatabaseSchema()

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "CC_FeatureFlag" (
      "key" TEXT NOT NULL PRIMARY KEY,
      "enabled" INTEGER NOT NULL DEFAULT 0,
      "description" TEXT NOT NULL DEFAULT '',
      "updatedBy" TEXT,
      "updatedAt" TEXT NOT NULL
    )
  `)

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "CC_IpRule" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "version" INTEGER NOT NULL DEFAULT 1,
      "ruleType" TEXT NOT NULL,
      "target" TEXT NOT NULL,
      "scope" TEXT NOT NULL DEFAULT 'all',
      "priority" INTEGER NOT NULL DEFAULT 100,
      "dryRun" INTEGER NOT NULL DEFAULT 1,
      "reason" TEXT NOT NULL,
      "createdBy" TEXT NOT NULL,
      "expiresAt" TEXT,
      "isActive" INTEGER NOT NULL DEFAULT 1,
      "hitCount" INTEGER NOT NULL DEFAULT 0,
      "createdAt" TEXT NOT NULL,
      "updatedAt" TEXT NOT NULL
    )
  `)
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "CC_IpRule_active_idx" ON "CC_IpRule"("isActive", "priority")`
  )

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "CC_AdminSession" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "username" TEXT NOT NULL,
      "ip" TEXT NOT NULL,
      "userAgent" TEXT,
      "deviceSummary" TEXT,
      "createdAt" TEXT NOT NULL,
      "lastActivityAt" TEXT NOT NULL,
      "expiresAt" TEXT NOT NULL,
      "revokedAt" TEXT,
      "revokeReason" TEXT
    )
  `)
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "CC_AdminSession_user_idx" ON "CC_AdminSession"("username", "createdAt")`
  )

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "CC_AuditLog" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "seq" INTEGER NOT NULL UNIQUE,
      "actor" TEXT NOT NULL,
      "action" TEXT NOT NULL,
      "resourceType" TEXT NOT NULL,
      "resourceId" TEXT NOT NULL,
      "result" TEXT NOT NULL,
      "sourceIp" TEXT NOT NULL,
      "correlationId" TEXT NOT NULL,
      "beforeJson" TEXT,
      "afterJson" TEXT,
      "prevHash" TEXT NOT NULL,
      "entryHash" TEXT NOT NULL,
      "createdAt" TEXT NOT NULL
    )
  `)
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "CC_AuditLog_createdAt_idx" ON "CC_AuditLog"("createdAt")`
  )
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "CC_AuditLog_actor_idx" ON "CC_AuditLog"("actor", "createdAt")`
  )

  coreTablesEnsured = true
}
