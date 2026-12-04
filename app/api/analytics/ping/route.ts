import { NextRequest, NextResponse } from "next/server"
import crypto from "crypto"
import { isValidVisitorId, recordVisitorPing } from "@/lib/analytics"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"
import { isFeatureEnabled } from "@/lib/control-center/feature-flags"
import { resolveGeoIpFromRequest } from "@/lib/control-center/geoip"
import {
  enqueueTelemetryEvent,
  sanitizeClientEventType,
  sanitizeReferrerHost,
  sanitizeRouteTemplate,
  sanitizeUtmValue,
} from "@/lib/control-center/telemetry-buffer"

const VISITOR_COOKIE_NAME = "capygo_vid"
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365
const MAX_TELEMETRY_BODY_BYTES = 2048

export async function POST(req: NextRequest) {
  try {
    const clientIp = getClientIp(req)
    const cookieId = req.cookies.get(VISITOR_COOKIE_NAME)?.value
    const visitorId = isValidVisitorId(cookieId) ? cookieId : crypto.randomUUID()
    const userAgent = req.headers.get("user-agent") || ""

    const stats = await recordVisitorPing(visitorId, userAgent)

    // Non-blocking Control Center telemetry ingestion (fail-open, rate-limited, strict allowlist)
    const rate = checkRateLimit(`cc_telemetry:${clientIp}`, 40, 60 * 1000)
    if (rate.allowed) {
      try {
        const [analyticsOn, visitorOn, geoOn] = await Promise.all([
          isFeatureEnabled("analytics_enabled"),
          isFeatureEnabled("visitor_tracking_enabled"),
          isFeatureEnabled("geoip_enabled"),
        ])
        if (analyticsOn && visitorOn) {
          const contentLen = Number(req.headers.get("content-length") || "0")
          let body: Record<string, unknown> = {}
          if (contentLen <= MAX_TELEMETRY_BODY_BYTES) {
            const rawText = await req.text().catch(() => "")
            if (rawText && rawText.length <= MAX_TELEMETRY_BODY_BYTES) {
              const parsed = JSON.parse(rawText)
              if (parsed && typeof parsed === "object") body = parsed as Record<string, unknown>
            }
          }

          const geo = geoOn
            ? resolveGeoIpFromRequest(req, clientIp)
            : {
                ip: clientIp,
                ipVersion: (clientIp.includes(":") ? 6 : 4) as 4 | 6,
                source: "unknown" as const,
                country: null,
                region: null,
                city: null,
                isp: null,
                asn: null,
                org: null,
                isVpnSignal: false,
              }

          const viewport =
            typeof body.viewport === "string" && /^\d{2,5}x\d{2,5}$/.test(body.viewport)
              ? body.viewport
              : null
          const language =
            typeof body.language === "string"
              ? body.language.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16) || null
              : null
          const timezone =
            typeof body.timezone === "string"
              ? body.timezone.trim().replace(/[^a-zA-Z0-9/_+-]/g, "").slice(0, 48) || null
              : null

          enqueueTelemetryEvent({
            visitorId,
            ip: geo.ip,
            geo,
            eventType: sanitizeClientEventType(body.eventType),
            routeTemplate: sanitizeRouteTemplate(body.path),
            referrerHost: sanitizeReferrerHost(body.referrer),
            utmSource: sanitizeUtmValue(body.utmSource),
            utmMedium: sanitizeUtmValue(body.utmMedium),
            utmCampaign: sanitizeUtmValue(body.utmCampaign),
            userAgent: userAgent.slice(0, 300),
            viewport,
            language,
            timezone,
          })
        }
      } catch {
        // Fail-open: telemetry errors never disrupt visitor stats or storefront
      }
    }

    const payload = stats.showVisitorStats
      ? stats
      : {
          onlineCount: 0,
          totalVisits: 0,
          todayVisits: 0,
          showVisitorStats: false,
        }

    const res = NextResponse.json(payload, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    })

    if (cookieId !== visitorId) {
      res.cookies.set(VISITOR_COOKIE_NAME, visitorId, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: ONE_YEAR_SECONDS,
        secure: process.env.NODE_ENV === "production",
      })
    }

    return res
  } catch (error) {
    console.error("[POST /api/analytics/ping] Error:", error)
    return NextResponse.json(
      { onlineCount: 0, totalVisits: 0, todayVisits: 0, showVisitorStats: false },
      { status: 200 }
    )
  }
}
