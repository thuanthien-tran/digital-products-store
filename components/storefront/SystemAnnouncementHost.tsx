"use client"

import { useEffect, useState, useCallback } from "react"
import { usePathname } from "next/navigation"
import type { ActiveAnnouncementsPayload, AnnouncementDTO } from "@/lib/announcements"
import { AnnouncementPopupCard, AnnouncementTopBarCard } from "./AnnouncementVisuals"

const DAY_MS = 24 * 60 * 60 * 1000

function storageKeyFor(item: AnnouncementDTO): string {
  return `capy_ann_dismissed_${item.id}_v${item.version}`
}

function isDismissedInStorage(item: AnnouncementDTO): boolean {
  if (item.frequency === "always") return false
  try {
    const raw = window.localStorage.getItem(storageKeyFor(item))
    if (!raw) return false
    if (item.frequency === "once") return true
    if (item.frequency === "daily") {
      const ts = Number(raw)
      if (!Number.isFinite(ts)) return false
      return Date.now() - ts < DAY_MS
    }
  } catch {
    return false
  }
  return false
}

function markDismissedInStorage(item: AnnouncementDTO) {
  if (item.frequency === "always") return
  try {
    window.localStorage.setItem(storageKeyFor(item), String(Date.now()))
  } catch {
    // ignore private mode storage errors
  }
}

export function SystemAnnouncementHost() {
  const pathname = usePathname()
  const isAdminRoute = pathname?.startsWith("/admin")

  const [topbar, setTopbar] = useState<AnnouncementDTO | null>(null)
  const [popup, setPopup] = useState<AnnouncementDTO | null>(null)

  useEffect(() => {
    if (isAdminRoute) {
      setTopbar(null)
      setPopup(null)
      return
    }

    let cancelled = false

    fetch("/api/announcements/active", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ActiveAnnouncementsPayload | null) => {
        if (cancelled || !data) return
        if (data.topbar && !isDismissedInStorage(data.topbar)) {
          setTopbar(data.topbar)
        }
        if (data.popup && !isDismissedInStorage(data.popup)) {
          setPopup(data.popup)
        }
      })
      .catch(() => {
        // Silent fail — announcements must never block storefront
      })

    return () => {
      cancelled = true
    }
  }, [isAdminRoute])

  const dismissTopbar = useCallback(() => {
    if (topbar) markDismissedInStorage(topbar)
    setTopbar(null)
  }, [topbar])

  const dismissPopup = useCallback(() => {
    if (popup) markDismissedInStorage(popup)
    setPopup(null)
  }, [popup])

  // Close popup on Escape key
  useEffect(() => {
    if (!popup) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismissPopup()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [popup, dismissPopup])

  if (isAdminRoute) return null

  return (
    <>
      {topbar ? (
        <div className="relative z-50">
          <AnnouncementTopBarCard item={topbar} onDismiss={dismissTopbar} />
        </div>
      ) : null}

      {popup ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={popup.title}
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={(e) => {
            if (e.target === e.currentTarget) dismissPopup()
          }}
        >
          <AnnouncementPopupCard item={popup} onDismiss={dismissPopup} />
        </div>
      ) : null}
    </>
  )
}
