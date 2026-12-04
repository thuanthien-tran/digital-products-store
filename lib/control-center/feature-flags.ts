import { prisma } from "@/lib/db"
import { ensureControlCenterCoreTables } from "./core-db"

export type ControlCenterFlagKey =
  | "analytics_enabled"
  | "visitor_tracking_enabled"
  | "geoip_enabled"
  | "geoip_external_fallback"
  | "security_rules_enabled"
  | "security_dry_run"
  | "automatic_ip_ban"
  | "monitoring_enabled"
  | "maintenance_mode"
  | "automation_enabled"
  | "ai_enabled"

export interface ControlCenterFlagDef {
  key: ControlCenterFlagKey
  defaultEnabled: boolean
  description: string
  category: "analytics" | "security" | "operations" | "future"
}

export const CONTROL_CENTER_FLAGS: readonly ControlCenterFlagDef[] = [
  {
    key: "analytics_enabled",
    defaultEnabled: true,
    description: "Bật thu thập thống kê & sự kiện vào analytics.db cô lập",
    category: "analytics",
  },
  {
    key: "visitor_tracking_enabled",
    defaultEnabled: true,
    description: "Ghi nhận phiên truy cập ẩn danh (Visitor & Session)",
    category: "analytics",
  },
  {
    key: "geoip_enabled",
    defaultEnabled: true,
    description: "Tra cứu vùng địa lý ưu tiên Cloudflare headers & cache cục bộ",
    category: "analytics",
  },
  {
    key: "geoip_external_fallback",
    defaultEnabled: false,
    description: "Cho phép gọi GeoIP bên ngoài khi không có header Cloudflare (Mặc định TẮT)",
    category: "analytics",
  },
  {
    key: "security_rules_enabled",
    defaultEnabled: true,
    description: "Bật Security Rule Engine (IP Allowlist/Blocklist/Temp Ban)",
    category: "security",
  },
  {
    key: "security_dry_run",
    defaultEnabled: true,
    description: "Chạy thử toàn bộ Security Rules (chỉ ghi log, không chặn thực tế)",
    category: "security",
  },
  {
    key: "automatic_ip_ban",
    defaultEnabled: false,
    description: "Tự động chặn IP theo Risk Score (Mặc định TẮT để tránh chặn nhầm)",
    category: "security",
  },
  {
    key: "monitoring_enabled",
    defaultEnabled: true,
    description: "Bật giám sát CPU/RAM/Disk, SQLite và Worker Health",
    category: "operations",
  },
  {
    key: "maintenance_mode",
    defaultEnabled: false,
    description: "Chế độ bảo trì (chỉ hiển thị thông báo trên storefront, Admin vẫn vào bình thường)",
    category: "operations",
  },
  {
    key: "automation_enabled",
    defaultEnabled: false,
    description: "Automation Center (Đợt 3 — Chưa kích hoạt)",
    category: "future",
  },
  {
    key: "ai_enabled",
    defaultEnabled: false,
    description: "AI Intelligence Summary (Đợt 3 — Chưa kích hoạt)",
    category: "future",
  },
] as const

export interface ControlCenterFlagRow {
  key: ControlCenterFlagKey
  enabled: boolean
  description: string
  category: ControlCenterFlagDef["category"]
  updatedBy: string | null
  updatedAt: string | null
}

let flagCache: { map: Map<ControlCenterFlagKey, boolean>; fetchedAt: number } | null = null
const FLAG_CACHE_TTL_MS = 5_000

export function invalidateFeatureFlagCache(): void {
  flagCache = null
}

export async function getAllFeatureFlags(): Promise<ControlCenterFlagRow[]> {
  await ensureControlCenterCoreTables()
  const rows = (await prisma.$queryRawUnsafe(
    `SELECT "key", "enabled", "updatedBy", "updatedAt" FROM "CC_FeatureFlag"`
  )) as Array<{ key: string; enabled: number; updatedBy: string | null; updatedAt: string | null }>

  const dbMap = new Map(rows.map((r) => [r.key, r]))
  const cacheMap = new Map<ControlCenterFlagKey, boolean>()

  const result = CONTROL_CENTER_FLAGS.map((def) => {
    const stored = dbMap.get(def.key)
    const enabled = stored ? stored.enabled === 1 : def.defaultEnabled
    cacheMap.set(def.key, enabled)
    return {
      key: def.key,
      enabled,
      description: def.description,
      category: def.category,
      updatedBy: stored?.updatedBy ?? null,
      updatedAt: stored?.updatedAt ?? null,
    }
  })

  flagCache = { map: cacheMap, fetchedAt: Date.now() }
  return result
}

export async function isFeatureEnabled(key: ControlCenterFlagKey): Promise<boolean> {
  if (flagCache && Date.now() - flagCache.fetchedAt < FLAG_CACHE_TTL_MS) {
    const v = flagCache.map.get(key)
    if (typeof v === "boolean") return v
  }
  try {
    const all = await getAllFeatureFlags()
    const found = all.find((f) => f.key === key)
    return found ? found.enabled : false
  } catch {
    const def = CONTROL_CENTER_FLAGS.find((f) => f.key === key)
    return def?.defaultEnabled ?? false
  }
}

export async function setFeatureFlag(
  key: ControlCenterFlagKey,
  enabled: boolean,
  updatedBy: string
): Promise<ControlCenterFlagRow[]> {
  await ensureControlCenterCoreTables()
  const def = CONTROL_CENTER_FLAGS.find((f) => f.key === key)
  if (!def) {
    throw new Error(`Feature flag không hợp lệ: ${key}`)
  }

  const nowIso = new Date().toISOString()
  await prisma.$executeRawUnsafe(
    `INSERT INTO "CC_FeatureFlag" ("key", "enabled", "description", "updatedBy", "updatedAt")
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT("key") DO UPDATE SET
       "enabled" = excluded."enabled",
       "updatedBy" = excluded."updatedBy",
       "updatedAt" = excluded."updatedAt"`,
    key,
    enabled ? 1 : 0,
    def.description,
    updatedBy,
    nowIso
  )

  invalidateFeatureFlagCache()
  return getAllFeatureFlags()
}
