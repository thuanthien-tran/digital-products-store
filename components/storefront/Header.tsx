"use client"

import { useState, useEffect, useRef } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Menu, X, ShoppingBag, Search, HelpCircle, MessageCircle, Zap, Sparkles, ArrowUpRight } from "lucide-react"

const ZALO_PHONE = (process.env.NEXT_PUBLIC_ZALO_PHONE_1 || "0356970964").replace(/\D/g, "")

interface HeaderProps {
  initialSettings?: {
    siteName: string
    logoUrl: string | null
    initials: string
  } | null
}

export function Header({ initialSettings }: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [isScrolled, setIsScrolled] = useState(false)
  const pathname = usePathname()
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const drawerRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const spotlightRef = useRef<HTMLDivElement>(null)

  // Scroll-aware elevation with hysteresis and constant outer height (prevents sticky layout jitter)
  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY
      setIsScrolled((prev) => (prev ? y > 8 : y > 32))
    }
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [])

  const [settings, setSettings] = useState(
    () =>
      initialSettings || {
        siteName: process.env.NEXT_PUBLIC_STORE_NAME || "CAPYGO",
        logoUrl: null,
        initials: "CG",
      }
  )

  useEffect(() => {
    if (!initialSettings) {
      fetch("/api/site-settings")
        .then((res) => res.json())
        .then((data) => {
          if (data && data.siteName) {
            setSettings({
              siteName: data.siteName,
              logoUrl: data.logoUrl || null,
              initials: data.initials || "CG",
            })
          }
        })
        .catch(() => {})
    }
  }, [initialSettings])

  // Close on Escape, trap focus inside mobile drawer, and lock body scroll cleanly
  useEffect(() => {
    if (!mobileMenuOpen) return

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"

    const drawerEl = drawerRef.current
    const focusableSelectors =
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    const focusables = drawerEl
      ? Array.from(drawerEl.querySelectorAll<HTMLElement>(focusableSelectors))
      : []

    focusables[0]?.focus()

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileMenuOpen(false)
        menuButtonRef.current?.focus()
        return
      }

      if (e.key === "Tab" && focusables.length > 0) {
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }

    document.addEventListener("keydown", handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener("keydown", handleKeyDown)
    }
  }, [mobileMenuOpen])

  // Handle hash scrolling when arriving from another page or hash changes
  useEffect(() => {
    if (typeof window === "undefined") return

    const scrollToHash = () => {
      const hash = window.location.hash.slice(1)
      if (!hash) return
      const element = document.getElementById(hash)
      if (element) {
        requestAnimationFrame(() => {
          element.scrollIntoView({
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
          })
        })
      }
    }

    scrollToHash()
    window.addEventListener("hashchange", scrollToHash)
    return () => window.removeEventListener("hashchange", scrollToHash)
  }, [pathname])

  const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    setMobileMenuOpen(false)
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return

    if (href === "/" && pathname === "/") {
      e.preventDefault()
      window.scrollTo({
        top: 0,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      })
      return
    }

    if (href.startsWith("/#")) {
      const targetId = href.replace("/#", "")
      if (pathname === "/") {
        e.preventDefault()
        const element = document.getElementById(targetId)
        if (element) {
          element.scrollIntoView({
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
          })
          window.history.pushState(null, "", `#${targetId}`)
        }
      }
    }
  }

  const standardLinks = [
    { href: "/san-pham", label: "Sản phẩm", icon: ShoppingBag },
    { href: "/lookup", label: "Tra cứu đơn", icon: Search },
    { href: "/#faq", label: "Hỗ trợ", icon: HelpCircle },
  ]

  const hotLinks = [
    { href: "/buff-muse", label: "Buff Token", icon: Zap, badge: "HOT", pulse: true },
    { href: "/muse-vip", label: "Tạo Acc Muse", icon: Sparkles, badge: "VIP", pulse: false },
  ]

  const isNavLinkActive = (href: string) =>
    href === "/san-pham"
      ? pathname.startsWith("/san-pham")
      : href === "/buff-muse"
      ? pathname.startsWith("/buff-muse")
      : href === "/muse-vip"
      ? pathname.startsWith("/muse-vip")
      : href === "/lookup"
      ? pathname.startsWith("/lookup")
      : false

  const handleBarPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || !barRef.current) return
    const rect = barRef.current.getBoundingClientRect()
    barRef.current.style.setProperty("--nav-x", `${e.clientX - rect.left}px`)
    barRef.current.style.setProperty("--nav-y", `${e.clientY - rect.top}px`)
    if (spotlightRef.current) spotlightRef.current.style.opacity = "1"
  }

  const handleBarPointerLeave = () => {
    if (spotlightRef.current) spotlightRef.current.style.opacity = "0"
  }

  return (
    <header className="sticky top-0 z-40 w-full h-[72px] px-3 sm:px-6 flex items-center">
      <div
        ref={barRef}
        onPointerMove={handleBarPointerMove}
        onPointerLeave={handleBarPointerLeave}
        className={`relative mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 rounded-2xl border bg-[#111B20]/95 backdrop-blur-md px-3.5 sm:px-5 overflow-hidden transition-[transform,border-color,box-shadow] duration-[210ms] ease-out ${
          isScrolled
            ? "-translate-y-0.5 border-[#2E444E] border-t-[#EAB067]/35 shadow-[0_14px_34px_-14px_rgba(0,0,0,0.92)]"
            : "translate-y-0 border-[#24353D] border-t-[#3B525E] shadow-[0_10px_28px_-16px_rgba(0,0,0,0.85)]"
        }`}
      >
        {/* Magnetic Cursor-Following Spotlight */}
        <div
          ref={spotlightRef}
          aria-hidden="true"
          style={{
            opacity: 0,
            background:
              "radial-gradient(240px circle at var(--nav-x, 50%) var(--nav-y, 50%), rgba(234, 176, 103, 0.14), rgba(36, 53, 61, 0.18) 45%, transparent 72%)",
          }}
          className="pointer-events-none absolute inset-0 transition-opacity duration-200"
        />

        {/* Left Zone: Logo + Divider + 5 Nav Links (Lead Bank style) */}
        <div className="relative z-10 flex items-center gap-3 lg:gap-4 min-w-0">
          <Link
            href="/"
            onClick={(e) => handleNavClick(e, "/")}
            className="flex items-center gap-2.5 shrink-0 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl"
          >
            <span className="flex size-8 sm:size-9 items-center justify-center rounded-xl bg-[#0A1014] border border-[#24353D] text-xs font-bold text-[#EAB067] tracking-wider overflow-hidden shrink-0 transition-btn group-hover:border-[#EAB067]/60">
              {settings.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={settings.logoUrl}
                  alt={settings.siteName}
                  className="size-full object-cover"
                />
              ) : (
                settings.initials
              )}
            </span>
            <span className="font-heading font-bold text-sm sm:text-base tracking-tight text-[#F3F6F8] group-hover:text-[#EAB067] transition-colors duration-150 whitespace-nowrap">
              {settings.siteName}
            </span>
          </Link>

          <div className="hidden lg:block h-5 w-px bg-[#24353D] shrink-0" aria-hidden="true" />

          <nav
            className="hidden lg:flex items-center gap-1.5 xl:gap-3 min-w-0"
            aria-label="Điều hướng chính"
          >
            {/* Nhóm 3 tính năng thường */}
            <div className="flex items-center gap-0.5 xl:gap-1">
              {standardLinks.map((link) => {
                const isActive = isNavLinkActive(link.href)
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    onClick={(e) => handleNavClick(e, link.href)}
                    className={`group/nav relative inline-flex items-center gap-1 px-2 xl:px-3 py-1.5 text-[12.5px] xl:text-sm font-medium rounded-lg transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      isActive
                        ? "text-[#F3F6F8] font-semibold bg-[#18252B]"
                        : "text-[#9BAAB2] hover:text-[#F3F6F8]"
                    }`}
                  >
                    <span>{link.label}</span>
                    {/* Center-out specular underline on hover/active */}
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-x-2 xl:inset-x-2.5 -bottom-0.5 h-[2px] rounded-full bg-[#EAB067] transition-transform duration-200 ease-out origin-center ${
                        isActive ? "scale-x-100" : "scale-x-0 group-hover/nav:scale-x-100"
                      }`}
                    />
                  </Link>
                )
              })}
            </div>

            <div className="h-4 w-px bg-[#24353D] shrink-0" aria-hidden="true" />

            {/* Cụm Amber Duo (2 tính năng HOT tách riêng nổi bật) */}
            <div className="flex items-center gap-1 p-0.5 rounded-xl bg-[#EAB067]/[0.09] border border-[#EAB067]/35 shadow-[0_0_20px_-8px_rgba(234,176,103,0.45)] shrink-0">
              {hotLinks.map((link) => {
                const Icon = link.icon
                const isActive = isNavLinkActive(link.href)
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    onClick={(e) => handleNavClick(e, link.href)}
                    className={`inline-flex items-center gap-1.5 px-2 xl:px-3 py-1 rounded-[9px] text-[12px] xl:text-[13px] font-semibold border transition-btn whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      isActive
                        ? "bg-[#EAB067]/22 border-[#EAB067]/60 text-[#EAB067] shadow-sm"
                        : "bg-[#0E161B]/65 border-transparent text-[#F3F6F8] hover:bg-[#EAB067]/16 hover:border-[#EAB067]/45 hover:text-[#FDE68A]"
                    }`}
                  >
                    {link.pulse && (
                      <span className="size-1.5 rounded-full bg-[#EAB067] animate-pulse shrink-0" aria-hidden="true" />
                    )}
                    <Icon className="size-3.5 text-[#EAB067] shrink-0" strokeWidth={2.1} />
                    <span>{link.label}</span>
                    {link.badge && (
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-extrabold uppercase tracking-wider leading-none ${
                          link.badge === "HOT"
                            ? "bg-[#EAB067] text-[#0E161B]"
                            : "hidden xl:inline-block bg-[#EAB067]/18 text-[#EAB067] border border-[#EAB067]/35"
                        }`}
                      >
                        {link.badge}
                      </span>
                    )}
                  </Link>
                )
              })}
            </div>
          </nav>
        </div>

        {/* Right Zone: Live 24/7 indicator + High-Contrast Zalo Support CTA */}
        <div className="relative z-10 hidden lg:flex items-center gap-2.5 shrink-0">
          <span
            className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#24353D] bg-[#0A1014] text-[11px] font-medium text-[#9BAAB2]"
            title="Hệ thống giao dịch tự động 24/7"
          >
            <span className="size-1.5 rounded-full bg-[#34D399] animate-pulse" aria-hidden="true" />
            <span>Auto 24/7</span>
          </span>

          <a
            href={`https://zalo.me/${ZALO_PHONE}`}
            target="_blank"
            rel="noopener noreferrer"
            className="group/zalo relative overflow-hidden inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#EAB067] hover:bg-[#F4C483] text-xs lg:text-[13px] font-bold text-[#0E161B] active:scale-[0.98] transition-btn whitespace-nowrap ring-1 ring-[#EAB067]/35 shadow-[0_6px_18px_-6px_rgba(234,176,103,0.55)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <MessageCircle className="size-3.5 shrink-0" strokeWidth={2.2} />
            <span>Zalo hỗ trợ</span>
            <ArrowUpRight className="size-3.5 shrink-0 transition-transform duration-150 group-hover/zalo:translate-x-0.5 group-hover/zalo:-translate-y-0.5" strokeWidth={2.2} />
          </a>
        </div>

        {/* Mobile & Tablet Menu Toggle */}
        <button
          ref={menuButtonRef}
          type="button"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          className="lg:hidden inline-flex size-11 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-secondary transition-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-nav-drawer"
          aria-label={mobileMenuOpen ? "Đóng menu điều hướng" : "Mở menu điều hướng"}
        >
          {mobileMenuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          id="mobile-nav-drawer"
          ref={drawerRef}
          role="dialog"
          aria-label="Menu điều hướng di động"
          className="lg:hidden fixed inset-x-3 top-[74px] z-50 rounded-2xl border border-[#24353D] bg-[#111B20]/98 backdrop-blur-md px-4 py-4 space-y-2 shadow-[0_20px_48px_-12px_rgba(0,0,0,0.95)] animate-fade-in max-h-[calc(100dvh-90px)] overflow-y-auto"
        >
          {/* Mobile: Cụm 2 tính năng HOT tách riêng */}
          <div className="p-1.5 rounded-xl bg-[#EAB067]/[0.08] border border-[#EAB067]/30 space-y-1">
            {hotLinks.map((link) => {
              const Icon = link.icon
              const isActive = isNavLinkActive(link.href)
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={(e) => handleNavClick(e, link.href)}
                  className={`flex items-center justify-between gap-3 min-h-[44px] px-3 py-2 text-sm font-semibold rounded-lg transition-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    isActive
                      ? "bg-[#EAB067]/20 text-[#EAB067] border border-[#EAB067]/50"
                      : "text-[#F3F6F8] hover:bg-[#EAB067]/12"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="size-4 text-[#EAB067] shrink-0" strokeWidth={2} />
                    <span>{link.label}</span>
                  </span>
                  {link.badge && (
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider bg-[#EAB067] text-[#0E161B]">
                      {link.badge}
                    </span>
                  )}
                </Link>
              )
            })}
          </div>

          <div className="h-px bg-border my-1.5" aria-hidden="true" />

          {/* Mobile: Nhóm 3 tính năng thường */}
          {standardLinks.map((link) => {
            const Icon = link.icon
            const isActive = isNavLinkActive(link.href)
            return (
              <Link
                key={link.href}
                href={link.href}
                onClick={(e) => handleNavClick(e, link.href)}
                className={`flex items-center justify-between gap-3 min-h-[44px] px-3.5 py-2.5 text-sm font-medium rounded-xl transition-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  isActive
                    ? "bg-secondary text-foreground font-semibold border border-border"
                    : "text-muted-foreground hover:text-foreground hover:bg-secondary/70"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="size-4 text-primary shrink-0" strokeWidth={1.75} />
                  <span>{link.label}</span>
                </span>
              </Link>
            )
          })}

          <div className="pt-2 mt-2 border-t border-border">
            <a
              href={`https://zalo.me/${ZALO_PHONE}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center justify-between min-h-[44px] px-3.5 py-2.5 rounded-xl bg-secondary border border-border text-sm font-medium text-foreground hover:border-primary/40 transition-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex items-center gap-2.5">
                <MessageCircle className="size-4 text-primary shrink-0" />
                <span>Nhắn tin Zalo hỗ trợ</span>
              </span>
              <span className="text-xs text-primary font-semibold">Mở ↗</span>
            </a>
          </div>
        </div>
      )}
    </header>
  )
}
