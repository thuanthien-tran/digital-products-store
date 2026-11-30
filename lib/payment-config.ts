import { prisma } from "./db"
import { decryptSecret, encryptSecret, maskApiKey } from "./crypto"

export type PaymentGatewayProvider = "sepay" | "timo_email"

export interface ResolvedPaymentConfig {
  activeProvider: PaymentGatewayProvider
  bankCode: string
  accountNumber: string
  accountName: string
  timoGmail: string
  timoAppPassword: string
  timoAppPasswordMasked: string
  hasTimoAppPassword: boolean
  timoSenderDomains: string
  requireAuthPass: boolean
  source: "db" | "env"
}

export interface PublicPaymentAdminConfig {
  activeProvider: PaymentGatewayProvider
  bankCode: string
  accountNumber: string
  accountName: string
  timoGmail: string
  timoAppPasswordMasked: string
  hasTimoAppPassword: boolean
  timoSenderDomains: string
  requireAuthPass: boolean
  source: "db" | "env"
}

let tableReady = false

async function ensurePaymentConfigTable(): Promise<void> {
  if (tableReady) return
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "PaymentGatewayConfig" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "activeProvider" TEXT NOT NULL DEFAULT 'sepay',
        "bankCode" TEXT NOT NULL DEFAULT 'MB',
        "accountNumber" TEXT NOT NULL DEFAULT '',
        "accountName" TEXT NOT NULL DEFAULT '',
        "timoGmail" TEXT NOT NULL DEFAULT '',
        "timoAppPasswordEncrypted" TEXT NOT NULL DEFAULT '',
        "timoSenderDomains" TEXT NOT NULL DEFAULT 'timo.vn',
        "requireAuthPass" INTEGER NOT NULL DEFAULT 1,
        "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `)
    tableReady = true
  } catch (err) {
    console.error("[PaymentGatewayConfig ensureTable Error]:", err)
  }
}

export async function getResolvedPaymentConfig(): Promise<ResolvedPaymentConfig> {
  await ensurePaymentConfigTable()

  let dbRow: {
    activeProvider: string
    bankCode: string
    accountNumber: string
    accountName: string
    timoGmail: string
    timoAppPasswordEncrypted: string
    timoSenderDomains: string
    requireAuthPass: number | boolean
  } | null = null

  try {
    const rows = await prisma.$queryRawUnsafe<
      Array<{
        activeProvider: string
        bankCode: string
        accountNumber: string
        accountName: string
        timoGmail: string
        timoAppPasswordEncrypted: string
        timoSenderDomains: string
        requireAuthPass: number | boolean
      }>
    >(
      `SELECT "activeProvider", "bankCode", "accountNumber", "accountName", "timoGmail", "timoAppPasswordEncrypted", "timoSenderDomains", "requireAuthPass" FROM "PaymentGatewayConfig" WHERE "id" = 'default' LIMIT 1;`
    )
    if (Array.isArray(rows) && rows.length > 0) {
      dbRow = rows[0]
    }
  } catch (err) {
    console.error("[PaymentGatewayConfig Read Error]:", err)
  }

  const envProvider: PaymentGatewayProvider =
    process.env.PAYMENT_GATEWAY === "timo_email" ? "timo_email" : "sepay"
  const envBankCode = (process.env.BANK_NAME || "MB").trim().toUpperCase()
  const envAccountNumber = (process.env.BANK_ACCOUNT_NUMBER || "0356970964").trim()
  const envAccountName = (process.env.BANK_ACCOUNT_NAME || "TRAN THUAN THIEN").trim()
  const envTimoGmail = (process.env.TIMO_GMAIL_USER || "").trim()
  const envTimoPass = (process.env.TIMO_GMAIL_APP_PASSWORD || "").trim()
  const envDomains = (process.env.TIMO_SENDER_DOMAINS || "timo.vn").trim()
  const envRequireAuth = process.env.TIMO_REQUIRE_AUTH_PASS !== "false"

  let dbPass = ""
  if (dbRow?.timoAppPasswordEncrypted) {
    try {
      dbPass = decryptSecret(dbRow.timoAppPasswordEncrypted).trim()
    } catch {
      dbPass = ""
    }
  }

  const activeProvider: PaymentGatewayProvider =
    dbRow?.activeProvider === "timo_email"
      ? "timo_email"
      : dbRow?.activeProvider === "sepay"
      ? "sepay"
      : envProvider

  const bankCode = (dbRow?.bankCode || envBankCode).trim().toUpperCase()
  const accountNumber = (dbRow?.accountNumber || envAccountNumber).trim()
  const accountName = (dbRow?.accountName || envAccountName).trim()
  const timoGmail = (dbRow?.timoGmail || envTimoGmail).trim()
  const timoAppPassword = dbPass || envTimoPass
  const timoSenderDomains = (dbRow?.timoSenderDomains || envDomains || "timo.vn").trim()
  const requireAuthPass =
    dbRow !== null ? Boolean(Number(dbRow.requireAuthPass)) : envRequireAuth

  return {
    activeProvider,
    bankCode,
    accountNumber,
    accountName,
    timoGmail,
    timoAppPassword,
    timoAppPasswordMasked: timoAppPassword ? maskApiKey(timoAppPassword) : "",
    hasTimoAppPassword: Boolean(timoAppPassword),
    timoSenderDomains,
    requireAuthPass,
    source: dbRow ? "db" : "env",
  }
}

export async function getPublicPaymentAdminConfig(): Promise<PublicPaymentAdminConfig> {
  const cfg = await getResolvedPaymentConfig()
  return {
    activeProvider: cfg.activeProvider,
    bankCode: cfg.bankCode,
    accountNumber: cfg.accountNumber,
    accountName: cfg.accountName,
    timoGmail: cfg.timoGmail,
    timoAppPasswordMasked: cfg.timoAppPasswordMasked,
    hasTimoAppPassword: cfg.hasTimoAppPassword,
    timoSenderDomains: cfg.timoSenderDomains,
    requireAuthPass: cfg.requireAuthPass,
    source: cfg.source,
  }
}

export async function savePaymentGatewayConfig(input: {
  activeProvider: PaymentGatewayProvider
  bankCode: string
  accountNumber: string
  accountName: string
  timoGmail: string
  timoAppPassword?: string
  timoSenderDomains?: string
  requireAuthPass?: boolean
}): Promise<PublicPaymentAdminConfig> {
  await ensurePaymentConfigTable()
  const current = await getResolvedPaymentConfig()

  const activeProvider: PaymentGatewayProvider =
    input.activeProvider === "timo_email" ? "timo_email" : "sepay"
  const bankCode = input.bankCode.trim().toUpperCase() || (activeProvider === "timo_email" ? "TIMO" : "MB")
  const accountNumber = input.accountNumber.trim()
  const accountName = input.accountName.trim().toUpperCase()
  const timoGmail = input.timoGmail.trim()
  const rawPass = typeof input.timoAppPassword === "string" ? input.timoAppPassword.replace(/\s+/g, "").trim() : ""
  const effectivePass = rawPass || current.timoAppPassword
  const timoSenderDomains = (input.timoSenderDomains || "timo.vn").trim() || "timo.vn"
  const requireAuthPass = input.requireAuthPass !== false ? 1 : 0

  if (!accountNumber || !accountName) {
    throw new Error("Vui lòng nhập đầy đủ Số tài khoản và Tên chủ tài khoản nhận tiền.")
  }

  if (activeProvider === "timo_email") {
    if (!timoGmail || !effectivePass) {
      throw new Error("Khi bật đối soát Timo Email, vui lòng nhập Gmail và Mật khẩu ứng dụng (App Password).")
    }
  }

  const encryptedPass = effectivePass ? encryptSecret(effectivePass) : ""

  await prisma.$executeRawUnsafe(
    `
      INSERT INTO "PaymentGatewayConfig" (
        "id", "activeProvider", "bankCode", "accountNumber", "accountName",
        "timoGmail", "timoAppPasswordEncrypted", "timoSenderDomains", "requireAuthPass", "updatedAt"
      )
      VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT("id") DO UPDATE SET
        "activeProvider" = excluded."activeProvider",
        "bankCode" = excluded."bankCode",
        "accountNumber" = excluded."accountNumber",
        "accountName" = excluded."accountName",
        "timoGmail" = excluded."timoGmail",
        "timoAppPasswordEncrypted" = excluded."timoAppPasswordEncrypted",
        "timoSenderDomains" = excluded."timoSenderDomains",
        "requireAuthPass" = excluded."requireAuthPass",
        "updatedAt" = CURRENT_TIMESTAMP;
    `,
    activeProvider,
    bankCode,
    accountNumber,
    accountName,
    timoGmail,
    encryptedPass,
    timoSenderDomains,
    requireAuthPass
  )

  return getPublicPaymentAdminConfig()
}
