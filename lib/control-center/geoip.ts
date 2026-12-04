import { getAnalyticsDb } from "./analytics-db"

export interface GeoIpResult {
  ip: string
  ipVersion: 4 | 6
  source: "cloudflare" | "local_private" | "cache" | "unknown"
  country: string | null
  region: string | null
  city: string | null
  isp: string | null
  asn: string | null
  org: string | null
  isVpnSignal: boolean
}

export function normalizeIp(raw: string): string {
  const trimmed = (raw || "").trim()
  if (!trimmed) return "127.0.0.1"
  // Strip IPv4-mapped IPv6 prefix ::ffff:
  if (trimmed.toLowerCase().startsWith("::ffff:")) {
    return trimmed.slice(7)
  }
  return trimmed.slice(0, 64)
}

export function detectIpVersion(ip: string): 4 | 6 {
  return ip.includes(":") ? 6 : 4
}

export function isPrivateOrLocalIp(ip: string): boolean {
  const clean = normalizeIp(ip)
  if (
    clean === "127.0.0.1" ||
    clean === "::1" ||
    clean === "localhost" ||
    clean.startsWith("10.") ||
    clean.startsWith("192.168.") ||
    clean.startsWith("169.254.") ||
    clean.startsWith("fc") ||
    clean.startsWith("fd") ||
    clean.startsWith("fe80:")
  ) {
    return true
  }
  const m172 = clean.match(/^172\.(\d+)\./)
  if (m172) {
    const second = Number(m172[1])
    if (second >= 16 && second <= 31) return true
  }
  return false
}

export function maskIpAddress(ip: string): string {
  const clean = normalizeIp(ip)
  if (clean.includes(":")) {
    const parts = clean.split(":")
    return `${parts.slice(0, 3).join(":")}:****`
  }
  const octets = clean.split(".")
  if (octets.length === 4) {
    return `${octets[0]}.${octets[1]}.${octets[2]}.***`
  }
  return "***"
}

/**
 * Resolves GeoIP strictly from trusted Cloudflare headers or local cache (0 external calls by default).
 */
export function resolveGeoIpFromRequest(req: Request, clientIp: string): GeoIpResult {
  const ip = normalizeIp(clientIp)
  const ipVersion = detectIpVersion(ip)

  if (isPrivateOrLocalIp(ip)) {
    return {
      ip,
      ipVersion,
      source: "local_private",
      country: "LOCAL",
      region: "Local Network",
      city: "Localhost",
      isp: "Private LAN",
      asn: null,
      org: null,
      isVpnSignal: false,
    }
  }

  // 1. Trusted Cloudflare headers (only when cf-connecting-ip is present)
  const hasCfHeader = Boolean(req.headers.get("cf-connecting-ip"))
  if (hasCfHeader) {
    const cfCountry = req.headers.get("cf-ipcountry")?.trim().toUpperCase() || null
    const cfCity = req.headers.get("cf-ipcity")?.trim() || null
    const cfRegion = req.headers.get("cf-region")?.trim() || null
    const cfAsn = req.headers.get("cf-asn")?.trim() || null
    if (cfCountry && cfCountry !== "XX" && cfCountry !== "T1") {
      const result: GeoIpResult = {
        ip,
        ipVersion,
        source: "cloudflare",
        country: cfCountry,
        region: cfRegion,
        city: cfCity,
        isp: null,
        asn: cfAsn ? `AS${cfAsn.replace(/^AS/i, "")}` : null,
        org: null,
        isVpnSignal: false,
      }
      saveGeoIpCache(result)
      return result
    }
  }

  // 2. Local SQLite GeoIP Cache (24h TTL)
  const db = getAnalyticsDb()
  if (db) {
    try {
      const nowIso = new Date().toISOString()
      const cached = db
        .prepare(
          `SELECT "country", "region", "city", "isp", "asn", "org", "isVpnSignal"
           FROM "CC_GeoIpCache"
           WHERE "ip" = ? AND "expiresAt" > ?
           LIMIT 1`
        )
        .get(ip, nowIso)
      if (cached) {
        return {
          ip,
          ipVersion,
          source: "cache",
          country: (cached.country as string) || null,
          region: (cached.region as string) || null,
          city: (cached.city as string) || null,
          isp: (cached.isp as string) || null,
          asn: (cached.asn as string) || null,
          org: (cached.org as string) || null,
          isVpnSignal: Boolean(cached.isVpnSignal),
        }
      }
    } catch {
      // ignore cache read error
    }
  }

  return {
    ip,
    ipVersion,
    source: "unknown",
    country: null,
    region: null,
    city: null,
    isp: null,
    asn: null,
    org: null,
    isVpnSignal: false,
  }
}

export function saveGeoIpCache(geo: GeoIpResult): void {
  const db = getAnalyticsDb()
  if (!db) return
  try {
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
    db.prepare(
      `INSERT INTO "CC_GeoIpCache"
         ("ip", "source", "country", "region", "city", "isp", "asn", "org", "isVpnSignal", "expiresAt")
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT("ip") DO UPDATE SET
         "source" = excluded."source",
         "country" = excluded."country",
         "region" = excluded."region",
         "city" = excluded."city",
         "isp" = excluded."isp",
         "asn" = excluded."asn",
         "org" = excluded."org",
         "isVpnSignal" = excluded."isVpnSignal",
         "expiresAt" = excluded."expiresAt"`
    ).run(
      geo.ip,
      geo.source,
      geo.country,
      geo.region,
      geo.city,
      geo.isp,
      geo.asn,
      geo.org,
      geo.isVpnSignal ? 1 : 0,
      expiresAt
    )
  } catch {
    // non-fatal
  }
}
