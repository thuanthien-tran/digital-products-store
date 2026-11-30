export interface RecentOrderEntry {
  id: string
  code: string
  createdAt: string
}

const STORAGE_KEY = "capygo_recent_orders"
const MAX_RECENT_ORDERS = 5

/** Read up to 5 recent orders stored locally on this browser (no credentials stored). */
export function getRecentOrders(): RecentOrderEntry[] {
  if (typeof window === "undefined") return []
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (item): item is RecentOrderEntry =>
          Boolean(item && typeof item.id === "string" && typeof item.code === "string")
      )
      .slice(0, MAX_RECENT_ORDERS)
  } catch {
    return []
  }
}

/** Save or promote an order to the top of the device's recent orders list. */
export function saveRecentOrder(entry: RecentOrderEntry): void {
  if (typeof window === "undefined" || !entry.id || !entry.code) return
  try {
    const existing = getRecentOrders().filter((item) => item.id !== entry.id)
    const next = [entry, ...existing].slice(0, MAX_RECENT_ORDERS)
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

/** Remove an order entry from the device's recent orders list. */
export function removeRecentOrder(id: string): RecentOrderEntry[] {
  if (typeof window === "undefined") return []
  try {
    const next = getRecentOrders().filter((item) => item.id !== id)
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    return next
  } catch {
    return []
  }
}
