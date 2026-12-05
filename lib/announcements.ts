import { unstable_cache, revalidateTag } from "next/cache"
import { prisma } from "@/lib/db"

export type AnnouncementDisplayType = "popup" | "topbar"
export type AnnouncementPreset = "hot" | "update" | "warning" | "info"
export type AnnouncementFrequency = "once" | "daily" | "always"
export type AnnouncementRuntimeStatus = "active" | "scheduled" | "expired" | "paused"

export interface AnnouncementDTO {
  id: string
  title: string
  content: string
  displayType: AnnouncementDisplayType
  preset: AnnouncementPreset
  badgeText: string | null
  ctaLabel: string | null
  ctaUrl: string | null
  couponCode: string | null
  frequency: AnnouncementFrequency
  priority: number
  isActive: boolean
  startAt: string | null
  endAt: string | null
  version: number
  createdAt: string
  updatedAt: string
  runtimeStatus: AnnouncementRuntimeStatus
}

export interface ActiveAnnouncementsPayload {
  popup: AnnouncementDTO | null
  topbar: AnnouncementDTO | null
}

export const ANNOUNCEMENT_CACHE_TAG = "system-announcements"

let tableEnsured = false
let ensurePromise: Promise<void> | null = null

export async function ensureAnnouncementTable(): Promise<void> {
  if (tableEnsured) return
  if (ensurePromise) return ensurePromise

  ensurePromise = (async () => {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "SystemAnnouncement" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "title" TEXT NOT NULL,
        "content" TEXT NOT NULL,
        "displayType" TEXT NOT NULL DEFAULT 'popup',
        "preset" TEXT NOT NULL DEFAULT 'hot',
        "badgeText" TEXT,
        "ctaLabel" TEXT,
        "ctaUrl" TEXT,
        "couponCode" TEXT,
        "frequency" TEXT NOT NULL DEFAULT 'once',
        "priority" INTEGER NOT NULL DEFAULT 10,
        "isActive" BOOLEAN NOT NULL DEFAULT true,
        "startAt" DATETIME,
        "endAt" DATETIME,
        "version" INTEGER NOT NULL DEFAULT 1,
        "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `)
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "SystemAnnouncement_isActive_displayType_priority_idx"
      ON "SystemAnnouncement"("isActive", "displayType", "priority");
    `)
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "SystemAnnouncement_startAt_endAt_idx"
      ON "SystemAnnouncement"("startAt", "endAt");
    `)
    tableEnsured = true
  })().finally(() => {
    ensurePromise = null
  })

  return ensurePromise
}

export function computeRuntimeStatus(
  item: { isActive: boolean; startAt: Date | string | null; endAt: Date | string | null },
  now: Date = new Date()
): AnnouncementRuntimeStatus {
  if (!item.isActive) return "paused"
  const start = item.startAt ? new Date(item.startAt) : null
  const end = item.endAt ? new Date(item.endAt) : null
  if (start && !Number.isNaN(start.getTime()) && now < start) return "scheduled"
  if (end && !Number.isNaN(end.getTime()) && now > end) return "expired"
  return "active"
}

export function serializeAnnouncement(row: any, now: Date = new Date()): AnnouncementDTO {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    displayType: row.displayType === "topbar" ? "topbar" : "popup",
    preset: (["hot", "update", "warning", "info"].includes(row.preset) ? row.preset : "hot") as AnnouncementPreset,
    badgeText: row.badgeText ?? null,
    ctaLabel: row.ctaLabel ?? null,
    ctaUrl: row.ctaUrl ?? null,
    couponCode: row.couponCode ?? null,
    frequency: (["once", "daily", "always"].includes(row.frequency) ? row.frequency : "once") as AnnouncementFrequency,
    priority: Number(row.priority) || 0,
    isActive: Boolean(row.isActive),
    startAt: row.startAt ? new Date(row.startAt).toISOString() : null,
    endAt: row.endAt ? new Date(row.endAt).toISOString() : null,
    version: Number(row.version) || 1,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
    runtimeStatus: computeRuntimeStatus(row, now),
  }
}

export function sanitizeAnnouncementUrl(url: string | null | undefined): string | null {
  if (!url) return null
  const trimmed = url.trim()
  if (!trimmed) return null
  // Allow relative internal paths starting with / (but not //protocol-relative)
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString()
    }
  } catch {
    return null
  }
  return null
}

export interface ValidatedAnnouncementInput {
  title: string
  content: string
  displayType: AnnouncementDisplayType
  preset: AnnouncementPreset
  badgeText: string | null
  ctaLabel: string | null
  ctaUrl: string | null
  couponCode: string | null
  frequency: AnnouncementFrequency
  priority: number
  isActive: boolean
  startAt: Date | null
  endAt: Date | null
}

export function validateAnnouncementInput(
  body: any
): { ok: true; data: ValidatedAnnouncementInput } | { ok: false; error: string } {
  const title = typeof body?.title === "string" ? body.title.trim() : ""
  const content = typeof body?.content === "string" ? body.content.trim() : ""

  if (title.length < 2 || title.length > 140) {
    return { ok: false, error: "Tiêu đề phải từ 2 đến 140 ký tự." }
  }
  if (content.length < 2 || content.length > 1200) {
    return { ok: false, error: "Nội dung thông báo phải từ 2 đến 1200 ký tự." }
  }

  const displayType: AnnouncementDisplayType = body?.displayType === "topbar" ? "topbar" : "popup"
  const preset: AnnouncementPreset = ["hot", "update", "warning", "info"].includes(body?.preset)
    ? body.preset
    : "hot"
  const frequency: AnnouncementFrequency = ["once", "daily", "always"].includes(body?.frequency)
    ? body.frequency
    : "once"

  const badgeText =
    typeof body?.badgeText === "string" && body.badgeText.trim()
      ? body.badgeText.trim().slice(0, 24)
      : null

  const ctaLabel =
    typeof body?.ctaLabel === "string" && body.ctaLabel.trim()
      ? body.ctaLabel.trim().slice(0, 40)
      : null

  const rawCtaUrl = typeof body?.ctaUrl === "string" ? body.ctaUrl.trim() : ""
  let ctaUrl: string | null = null
  if (rawCtaUrl) {
    ctaUrl = sanitizeAnnouncementUrl(rawCtaUrl)
    if (!ctaUrl) {
      return { ok: false, error: "Link nút CTA phải bắt đầu bằng / hoặc http://, https://." }
    }
  }

  const couponCode =
    typeof body?.couponCode === "string" && body.couponCode.trim()
      ? body.couponCode.trim().toUpperCase().slice(0, 32)
      : null

  const priorityNum = Number(body?.priority)
  const priority = Number.isFinite(priorityNum) ? Math.max(0, Math.min(999, Math.round(priorityNum))) : 10
  const isActive = body?.isActive === undefined ? true : Boolean(body.isActive)

  let startAt: Date | null = null
  if (body?.startAt) {
    const parsed = new Date(body.startAt)
    if (Number.isNaN(parsed.getTime())) {
      return { ok: false, error: "Thời gian bắt đầu không hợp lệ." }
    }
    startAt = parsed
  }

  let endAt: Date | null = null
  if (body?.endAt) {
    const parsed = new Date(body.endAt)
    if (Number.isNaN(parsed.getTime())) {
      return { ok: false, error: "Thời gian kết thúc không hợp lệ." }
    }
    endAt = parsed
  }

  if (startAt && endAt && endAt <= startAt) {
    return { ok: false, error: "Thời gian kết thúc phải sau thời gian bắt đầu." }
  }

  return {
    ok: true,
    data: {
      title,
      content,
      displayType,
      preset,
      badgeText,
      ctaLabel,
      ctaUrl,
      couponCode,
      frequency,
      priority,
      isActive,
      startAt,
      endAt,
    },
  }
}

async function fetchEnabledAnnouncementsRaw() {
  try {
    await ensureAnnouncementTable()
    return await prisma.systemAnnouncement.findMany({
      where: { isActive: true },
      orderBy: [{ priority: "desc" }, { updatedAt: "desc" }],
      take: 30,
    })
  } catch (err) {
    console.error("[getActiveAnnouncements] DB error:", err)
    return []
  }
}

const cachedEnabledAnnouncements = unstable_cache(
  fetchEnabledAnnouncementsRaw,
  ["system-announcements-enabled"],
  { tags: [ANNOUNCEMENT_CACHE_TAG], revalidate: 60 }
)

/**
 * Returns at most 1 highest-priority active Popup and 1 highest-priority active Top Bar
 * evaluated against the exact current server timestamp (so scheduled startAt/endAt triggers on time).
 */
export async function getActiveAnnouncements(): Promise<ActiveAnnouncementsPayload> {
  const rows = await cachedEnabledAnnouncements().catch(() => fetchEnabledAnnouncementsRaw())
  const now = new Date()

  let popup: AnnouncementDTO | null = null
  let topbar: AnnouncementDTO | null = null

  for (const row of rows) {
    if (computeRuntimeStatus(row, now) !== "active") continue
    if (row.displayType === "topbar") {
      if (!topbar) topbar = serializeAnnouncement(row, now)
    } else {
      if (!popup) popup = serializeAnnouncement(row, now)
    }
    if (popup && topbar) break
  }

  return { popup, topbar }
}

export function invalidateAnnouncementCache() {
  try {
    revalidateTag(ANNOUNCEMENT_CACHE_TAG, "max")
  } catch {
    try {
      ;(revalidateTag as any)(ANNOUNCEMENT_CACHE_TAG)
    } catch {
      // ignore outside Next request context
    }
  }
}
