"use client"

import { useState, useMemo, useEffect, useRef, useId } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import {
  Search,
  X,
  RefreshCw,
  ChevronDown,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  Zap,
  Sparkles,
  ArrowRight,
  Check,
  ShieldCheck,
  LayoutGrid,
  List,
} from "lucide-react"
import { ProductCard, type ProductCardVariant } from "@/components/storefront/ProductCard"
import { BrandIcon } from "@/components/storefront/BrandIcons"
import { FeaturedBentoShowcase } from "@/components/storefront/FeaturedBentoShowcase"
import { formatPrice, normalizeVietnamese } from "@/lib/utils"

export type StorefrontVariant = ProductCardVariant

export interface StorefrontProduct {
  id: string
  name: string
  slug: string
  isFeatured?: boolean
  sortOrder?: number
  description?: string
  images?: string[]
  groupId: string | null
  groupName: string
  deliveryType: string
  fulfillmentType?: string
  statusOverride?: string
  highlights?: string[]
  warrantyTerms?: string | null
  noticeNotes?: string | null
  variants: StorefrontVariant[]
}

export interface StorefrontGroup {
  id: string
  name: string
}

interface StorefrontCatalogProps {
  groups: StorefrontGroup[]
  products: StorefrontProduct[]
  showFeatured?: boolean
  title?: string
  subtitle?: string
  sidebarLayout?: boolean
}

const ITEMS_PER_PAGE = 9

type PriceRangeKey = "all" | "under_50k" | "50k_100k" | "100k_200k" | "above_200k"
type SortOptionKey = "default" | "price_asc" | "price_desc" | "name_asc" | "name_desc"

const viCollator = new Intl.Collator("vi", { sensitivity: "base", numeric: true })

export function StorefrontCatalog({
  groups,
  products,
  showFeatured = true,
  title = "Danh sách sản phẩm",
  subtitle,
  sidebarLayout = false,
}: StorefrontCatalogProps) {
  const catalogId = useId()
  const [catalogProducts, setCatalogProducts] = useState<StorefrontProduct[]>(products)
  const [catalogGroups, setCatalogGroups] = useState<StorefrontGroup[]>(groups)
  const [selectedGroup, setSelectedGroup] = useState<string>("all")
  const [searchQuery, setSearchQuery] = useState("")
  const [priceRange, setPriceRange] = useState<PriceRangeKey>("all")
  const [sortBy, setSortBy] = useState<SortOptionKey>("default")
  const [onlyInStock, setOnlyInStock] = useState<boolean>(false)
  const [quickViewProduct, setQuickViewProduct] = useState<StorefrontProduct | null>(null)
  const [selectedBuffVariantId, setSelectedBuffVariantId] = useState<string>("")
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid")
  const [currentPage, setCurrentPage] = useState<number>(1)
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState<boolean>(false)
  const [liveStockMap, setLiveStockMap] = useState<
    Record<string, { availableStock: number; isPurchasable: boolean }>
  >({})
  const tabListRef = useRef<HTMLDivElement>(null)
  const tabIndicatorRef = useRef<HTMLSpanElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  // Press "/" anywhere (outside inputs) to jump straight to search
  useEffect(() => {
    const handleSlashShortcut = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return
      }
      e.preventDefault()
      searchInputRef.current?.focus()
    }
    window.addEventListener("keydown", handleSlashShortcut)
    return () => window.removeEventListener("keydown", handleSlashShortcut)
  }, [])

  useEffect(() => {
    setCatalogProducts(products)
  }, [products])

  useEffect(() => {
    setCatalogGroups(groups)
  }, [groups])

  // Live Auto-Sync catalog from server API
  const fetchLiveCatalog = async () => {
    try {
      const res = await fetch("/api/store/catalog", { cache: "no-store" })
      if (!res.ok) return
      const data = await res.json()
      if (Array.isArray(data.products)) {
        setCatalogProducts(data.products)
      }
      if (Array.isArray(data.groups)) {
        setCatalogGroups(data.groups)
      }
    } catch {
      // silent
    }
  }

  // Cross-tab and visibility auto-sync listeners
  useEffect(() => {
    let bc: BroadcastChannel | null = null
    try {
      bc = new BroadcastChannel("store_catalog_sync")
      bc.onmessage = () => {
        void fetchLiveCatalog()
      }
    } catch {}

    const handleStorage = (e: StorageEvent) => {
      if (e.key === "store_catalog_sync") {
        void fetchLiveCatalog()
      }
    }
    window.addEventListener("storage", handleStorage)

    const handleVisibilityOrFocus = () => {
      if (typeof document !== "undefined" && !document.hidden) {
        void fetchLiveCatalog()
      }
    }
    document.addEventListener("visibilitychange", handleVisibilityOrFocus)
    window.addEventListener("focus", handleVisibilityOrFocus)

    const interval = setInterval(() => {
      if (typeof document !== "undefined" && !document.hidden) {
        void fetchLiveCatalog()
      }
    }, 10000)

    return () => {
      if (bc) bc.close()
      window.removeEventListener("storage", handleStorage)
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus)
      window.removeEventListener("focus", handleVisibilityOrFocus)
      clearInterval(interval)
    }
  }, [])

  const allVariantIds = useMemo(() => {
    return catalogProducts.flatMap((p) => p.variants.map((v) => v.id))
  }, [catalogProducts])

  // Periodic lightweight live stock update (paused when tab is hidden)
  useEffect(() => {
    if (allVariantIds.length === 0) return

    let isMounted = true
    const checkAvailability = async () => {
      if (typeof document !== "undefined" && document.hidden) return
      try {
        const idBatch = allVariantIds.slice(0, 50).join(",")
        const res = await fetch(
          `/api/store/availability?variantIds=${encodeURIComponent(idBatch)}`,
          { cache: "no-store" }
        )
        if (!res.ok) return
        const data = await res.json()
        if (data.items && isMounted) {
          setLiveStockMap((prev) => {
            const next = { ...prev }
            for (const item of data.items) {
              next[item.variantId] = {
                availableStock: item.availableStock,
                isPurchasable: item.isPurchasable,
              }
            }
            return next
          })
        }
      } catch {
        // silent
      }
    }

    const interval = setInterval(checkAvailability, 25000)
    return () => {
      isMounted = false
      clearInterval(interval)
    }
  }, [allVariantIds])

  const productsWithLiveStock = useMemo(() => {
    if (Object.keys(liveStockMap).length === 0) return catalogProducts
    return catalogProducts.map((p) => ({
      ...p,
      variants: p.variants.map((v) => {
        const live = liveStockMap[v.id]
        if (!live) return v
        return {
          ...v,
          availableStock: live.availableStock,
        }
      }),
    }))
  }, [catalogProducts, liveStockMap])

  // Featured Products ("Gói nổi bật" — strictly respects Admin's selection and sortOrder)
  const featuredProducts = useMemo(() => {
    return productsWithLiveStock
      .filter((p) => Boolean(p.isFeatured))
      .sort((a, b) => {
        const orderA = a.sortOrder ?? 0
        const orderB = b.sortOrder ?? 0
        if (orderA !== orderB) return orderA - orderB
        return a.id.localeCompare(b.id)
      })
      .slice(0, 6)
  }, [productsWithLiveStock])

  const handleScrollToCatalog = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    const target = document.getElementById("catalog-heading")
    if (target) {
      target.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      })
      window.history.pushState(null, "", "#catalog-heading")
    }
  }

  // Featured Carousel Mobile Controls
  const [featuredIndex, setFeaturedIndex] = useState(0)
  const featuredCarouselRef = useRef<HTMLDivElement>(null)
  const activeFeaturedIdRef = useRef<string | null>(null)

  useEffect(() => {
    if (featuredProducts.length === 0) {
      setFeaturedIndex(0)
      activeFeaturedIdRef.current = null
      return
    }

    if (activeFeaturedIdRef.current) {
      const existingIdx = featuredProducts.findIndex(
        (p) => p.id === activeFeaturedIdRef.current
      )
      if (existingIdx !== -1) {
        setFeaturedIndex(existingIdx)
        return
      }
    }

    setFeaturedIndex((prev) => {
      const clamped = Math.min(prev, featuredProducts.length - 1)
      activeFeaturedIdRef.current = featuredProducts[clamped]?.id || null
      return clamped
    })
  }, [featuredProducts])

  useEffect(() => {
    const container = featuredCarouselRef.current
    if (!container || featuredProducts.length <= 1) return

    const slides = container.querySelectorAll<HTMLElement>("[data-featured-slide]")
    if (slides.length === 0) return

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
            const idxAttr = entry.target.getAttribute("data-slide-index")
            const idAttr = entry.target.getAttribute("data-product-id")
            if (idxAttr !== null) {
              const parsed = parseInt(idxAttr, 10)
              if (!isNaN(parsed)) {
                setFeaturedIndex(parsed)
                if (idAttr) activeFeaturedIdRef.current = idAttr
              }
            }
          }
        }
      },
      { root: container, threshold: 0.5 }
    )

    slides.forEach((s) => observer.observe(s))
    return () => observer.disconnect()
  }, [featuredProducts])

  const scrollFeaturedTo = (index: number) => {
    const container = featuredCarouselRef.current
    if (!container) return
    const slides = container.querySelectorAll<HTMLElement>("[data-featured-slide]")
    const target = slides[index]
    if (target) {
      target.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
        block: "nearest",
        inline: "start",
      })
      setFeaturedIndex(index)
      const idAttr = target.getAttribute("data-product-id")
      if (idAttr) activeFeaturedIdRef.current = idAttr
    }
  }

  const activeGroups = useMemo(() => {
    return catalogGroups
      .filter((g) => productsWithLiveStock.some((p) => p.groupId === g.id))
      .map((g) => ({
        id: g.id,
        name: g.name,
        count: productsWithLiveStock.filter((p) => p.groupId === g.id).length,
      }))
  }, [catalogGroups, productsWithLiveStock])

  const getProductLowestPrice = (p: StorefrontProduct): number => {
    if (!p.variants || p.variants.length === 0) return 0
    const inStock = p.variants.filter((v) => v.availableStock > 0)
    const pool = inStock.length > 0 ? inStock : p.variants
    return pool.reduce(
      (min, v) => (v.priceCents < min ? v.priceCents : min),
      pool[0].priceCents
    )
  }

  const filteredProducts = useMemo(() => {
    const qTrim = searchQuery.trim().toLowerCase()
    const qNorm = normalizeVietnamese(searchQuery)

    const list = productsWithLiveStock.filter((p) => {
      if (selectedGroup !== "all" && p.groupId !== selectedGroup) return false

      if (onlyInStock) {
        const isAvailable =
          p.statusOverride !== "out_of_stock" &&
          (p.deliveryType === "contact" ||
            p.fulfillmentType === "buff" ||
            p.deliveryType === "buff" ||
            p.variants.some((v) => v.availableStock > 0))
        if (!isAvailable) return false
      }

      const lowestPrice = getProductLowestPrice(p)
      if (priceRange === "under_50k" && lowestPrice >= 50000) return false
      if (priceRange === "50k_100k" && (lowestPrice < 50000 || lowestPrice > 100000)) return false
      if (priceRange === "100k_200k" && (lowestPrice < 100000 || lowestPrice > 200000)) return false
      if (priceRange === "above_200k" && lowestPrice <= 200000) return false

      if (!qTrim) return true

      if (
        p.name.toLowerCase().includes(qTrim) ||
        normalizeVietnamese(p.name).includes(qNorm)
      ) {
        return true
      }
      if (
        p.groupName.toLowerCase().includes(qTrim) ||
        normalizeVietnamese(p.groupName).includes(qNorm)
      ) {
        return true
      }
      if (
        (p.description || "").toLowerCase().includes(qTrim) ||
        normalizeVietnamese(p.description || "").includes(qNorm)
      ) {
        return true
      }

      return p.variants.some(
        (v) =>
          v.name.toLowerCase().includes(qTrim) ||
          normalizeVietnamese(v.name).includes(qNorm)
      )
    })

    const sorted = [...list]
    if (sortBy === "price_asc") {
      sorted.sort((a, b) => getProductLowestPrice(a) - getProductLowestPrice(b))
    } else if (sortBy === "price_desc") {
      sorted.sort((a, b) => getProductLowestPrice(b) - getProductLowestPrice(a))
    } else if (sortBy === "name_asc") {
      sorted.sort((a, b) => viCollator.compare(a.name, b.name))
    } else if (sortBy === "name_desc") {
      sorted.sort((a, b) => viCollator.compare(b.name, a.name))
    } else {
      sorted.sort((a, b) => {
        const aBuffReady =
          (a.fulfillmentType === "buff" || a.deliveryType === "buff") &&
          a.statusOverride !== "out_of_stock" &&
          a.variants.some((v) => v.availableStock > 0)
        const bBuffReady =
          (b.fulfillmentType === "buff" || b.deliveryType === "buff") &&
          b.statusOverride !== "out_of_stock" &&
          b.variants.some((v) => v.availableStock > 0)
        if (aBuffReady !== bBuffReady) return aBuffReady ? -1 : 1
        return (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
      })
    }

    return sorted
  }, [productsWithLiveStock, selectedGroup, searchQuery, priceRange, sortBy, onlyInStock])

  const buffSpotlightProduct = useMemo(() => {
    return (
      productsWithLiveStock.find(
        (p) =>
          (p.fulfillmentType === "buff" || p.deliveryType === "buff") &&
          p.statusOverride !== "out_of_stock" &&
          p.variants.some((v) => v.availableStock > 0)
      ) || null
    )
  }, [productsWithLiveStock])

  const handleResetFilters = () => {
    setSearchQuery("")
    setSelectedGroup("all")
    setPriceRange("all")
    setSortBy("default")
    setOnlyInStock(false)
    setCurrentPage(1)
  }

  useEffect(() => {
    setCurrentPage(1)
  }, [selectedGroup, searchQuery, priceRange, sortBy, onlyInStock])

  useEffect(() => {
    if (!quickViewProduct) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setQuickViewProduct(null)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [quickViewProduct])

  // Smooth GPU sliding pill behind active category tab (zero layout shift)
  useEffect(() => {
    const listEl = tabListRef.current
    const indicatorEl = tabIndicatorRef.current
    if (!listEl || !indicatorEl) return

    const updateIndicator = () => {
      const activeBtn = listEl.querySelector<HTMLButtonElement>(
        `[data-category-tab="${CSS.escape(selectedGroup)}"]`
      )
      if (!activeBtn) {
        indicatorEl.style.opacity = "0"
        return
      }
      indicatorEl.style.width = `${activeBtn.offsetWidth}px`
      indicatorEl.style.transform = `translate3d(${activeBtn.offsetLeft}px, 0, 0)`
      indicatorEl.style.opacity = "1"

      // Auto-center active category tab on mobile when strip overflows horizontally
      if (listEl.scrollWidth > listEl.clientWidth + 4) {
        const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        activeBtn.scrollIntoView({
          behavior: prefersReduced ? "auto" : "smooth",
          inline: "center",
          block: "nearest",
        })
      }
    }

    const rafId = requestAnimationFrame(updateIndicator)
    window.addEventListener("resize", updateIndicator, { passive: true })
    return () => {
      cancelAnimationFrame(rafId)
      window.removeEventListener("resize", updateIndicator)
    }
  }, [selectedGroup, catalogGroups, productsWithLiveStock.length])

  const totalPages = Math.ceil(filteredProducts.length / ITEMS_PER_PAGE) || 1
  const validPage = Math.min(Math.max(1, currentPage), totalPages)

  const paginatedProducts = useMemo(() => {
    const start = (validPage - 1) * ITEMS_PER_PAGE
    return filteredProducts.slice(start, start + ITEMS_PER_PAGE)
  }, [filteredProducts, validPage])

  const handlePageChange = (page: number) => {
    if (page < 1 || page > totalPages || page === validPage) return
    setCurrentPage(page)
    const target = document.getElementById("catalog-heading")
    if (target) {
      target.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      })
    }
  }

  const currentGroupName = useMemo(() => {
    if (selectedGroup === "all") return null
    return catalogGroups.find((g) => g.id === selectedGroup)?.name || null
  }, [catalogGroups, selectedGroup])

  const trimmedQuery = searchQuery.trim()
  const hasActiveFilters = Boolean(
    trimmedQuery || selectedGroup !== "all" || priceRange !== "all" || sortBy !== "default" || onlyInStock
  )

  const priceRangeLabels: Record<PriceRangeKey, string> = {
    all: "Tất cả mức giá",
    under_50k: "Dưới 50.000₫",
    "50k_100k": "50.000₫ – 100.000₫",
    "100k_200k": "100.000₫ – 200.000₫",
    above_200k: "Trên 200.000₫",
  }

  const sortOptionLabels: Record<SortOptionKey, string> = {
    default: "Sắp xếp mặc định",
    price_asc: "Giá: Thấp đến cao",
    price_desc: "Giá: Cao đến thấp",
    name_asc: "Tên: A – Z",
    name_desc: "Tên: Z – A",
  }

  const renderResultSummary = (compactChipsOnly = false) => {
    if (compactChipsOnly && !hasActiveFilters) return null

    return (
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-sm">
        {!compactChipsOnly && (
          <p className="text-muted-foreground">
            Hiển thị{" "}
            <strong
              key={filteredProducts.length}
              className="inline-block font-semibold text-foreground tabular-nums animate-price-flash"
            >
              {filteredProducts.length}
            </strong>{" "}
            sản phẩm
            {currentGroupName ? (
              <>
                {" "}
                trong <strong className="font-semibold text-foreground">{currentGroupName}</strong>
              </>
            ) : null}
          </p>
        )}

      {hasActiveFilters && (
        <div className="flex items-center gap-2 flex-wrap">
          {trimmedQuery && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-secondary text-foreground border border-border animate-chip-in">
              <span>“{trimmedQuery}”</span>
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Xóa từ khóa tìm kiếm"
                className="text-muted-foreground hover:text-foreground transition-colors duration-150"
              >
                <X className="size-3.5" />
              </button>
            </span>
          )}

          {priceRange !== "all" && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-secondary text-foreground border border-border animate-chip-in">
              <span>{priceRangeLabels[priceRange]}</span>
              <button
                type="button"
                onClick={() => setPriceRange("all")}
                aria-label="Bỏ lọc giá"
                className="text-muted-foreground hover:text-foreground transition-colors duration-150"
              >
                <X className="size-3.5" />
              </button>
            </span>
          )}

          {onlyInStock && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-[#10B981]/15 text-[#34D399] border border-[#10B981]/30 animate-chip-in">
              <span>Chỉ hiện còn hàng</span>
              <button
                type="button"
                onClick={() => setOnlyInStock(false)}
                aria-label="Bỏ lọc còn hàng"
                className="hover:text-white transition-colors duration-150 cursor-pointer"
              >
                <X className="size-3.5" />
              </button>
            </span>
          )}

          {sortBy !== "default" && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-secondary text-foreground border border-border animate-chip-in">
              <span>{sortOptionLabels[sortBy]}</span>
              <button
                type="button"
                onClick={() => setSortBy("default")}
                aria-label="Đặt lại sắp xếp"
                className="text-muted-foreground hover:text-foreground transition-colors duration-150"
              >
                <X className="size-3.5" />
              </button>
            </span>
          )}

          <button
            type="button"
            onClick={handleResetFilters}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-primary hover:bg-primary/10 transition-btn"
          >
            <RefreshCw className="size-3.5" />
            <span>Xóa bộ lọc</span>
          </button>
        </div>
      )}

      {/* Grid / List View Switcher */}
      {!compactChipsOnly && (
        <div
          role="group"
          aria-label="Chế độ hiển thị"
          className="inline-flex items-center h-8 p-0.5 rounded-xl bg-[#111B20] border border-[#24353D] shrink-0 ml-auto"
        >
          <button
            type="button"
            onClick={() => setViewMode("grid")}
            aria-pressed={viewMode === "grid"}
            title="Hiển thị dạng lưới"
            className={`inline-flex items-center justify-center size-7 rounded-[9px] transition-btn cursor-pointer ${
              viewMode === "grid"
                ? "bg-[#EAB067] text-[#0E161B] shadow-sm"
                : "text-[#9BAAB2] hover:text-white"
            }`}
          >
            <LayoutGrid className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode("list")}
            aria-pressed={viewMode === "list"}
            title="Hiển thị dạng danh sách"
            className={`inline-flex items-center justify-center size-7 rounded-[9px] transition-btn cursor-pointer ${
              viewMode === "list"
                ? "bg-[#EAB067] text-[#0E161B] shadow-sm"
                : "text-[#9BAAB2] hover:text-white"
            }`}
          >
            <List className="size-3.5" />
          </button>
        </div>
      )}
    </div>
    )
  }

  const renderProductGridContent = () => {
    if (products.length === 0) {
      return (
        <EmptyState
          title="Cửa hàng đang cập nhật sản phẩm"
          description="Danh mục đang được bổ sung. Vui lòng quay lại sau hoặc nhắn Zalo nếu bạn cần tìm gói cụ thể."
        />
      )
    }

    if (filteredProducts.length === 0) {
      return (
        <EmptyState
          icon={<Search className="size-5" />}
          title="Không tìm thấy sản phẩm phù hợp"
          description="Thử đổi từ khóa tìm kiếm (ví dụ: Canva, ChatGPT, YouTube, Muse) hoặc xóa bộ lọc đang áp dụng."
          action={
            <Button
              type="button"
              onClick={handleResetFilters}
              className="h-11 px-5 rounded-xl text-sm font-semibold bg-primary text-primary-foreground hover:bg-caramel-light transition-btn"
            >
              <RefreshCw className="size-4 mr-1.5" />
              <span>Xóa bộ lọc và xem tất cả</span>
            </Button>
          }
        />
      )
    }

    return (
      <div className="space-y-6">
        {/* Responsive Grid / List View with staggered GPU entrance */}
        <div
          key={`${selectedGroup}-${priceRange}-${sortBy}-${onlyInStock}-${viewMode}-${validPage}`}
          className={
            viewMode === "list"
              ? "flex flex-col gap-3"
              : sidebarLayout
              ? "grid grid-cols-2 gap-3 sm:gap-5 items-stretch"
              : "grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-5 items-stretch"
          }
        >
          {paginatedProducts.map((p, idx) => (
            <div
              key={`${selectedGroup}-${viewMode}-${p.id}`}
              style={{ "--stagger-delay": `${Math.min(idx, 8) * 35}ms` } as React.CSSProperties}
              className="h-full flex flex-col min-w-0 catalog-card-enter"
            >
              <ProductCard
                id={p.id}
                name={p.name}
                slug={p.slug}
                description={p.description}
                images={p.images}
                groupId={p.groupId}
                groupName={p.groupName}
                deliveryType={p.deliveryType}
                fulfillmentType={p.fulfillmentType}
                statusOverride={p.statusOverride}
                highlights={p.highlights}
                warrantyTerms={p.warrantyTerms}
                noticeNotes={p.noticeNotes}
                variants={p.variants}
                viewMode={viewMode}
                onQuickView={() => setQuickViewProduct(p)}
              />
            </div>
          ))}
        </div>

        {/* Pagination — Clean Single-Row Floating Bubble Buttons */}
        {totalPages > 1 && (
          <nav
            className="flex items-center justify-center pt-5 sm:pt-6 border-t border-border"
            aria-label="Phân trang danh mục sản phẩm"
          >
            <div className="inline-flex items-center gap-1.5 sm:gap-2 flex-nowrap justify-center">
              <button
                type="button"
                onClick={() => handlePageChange(validPage - 1)}
                disabled={validPage <= 1}
                className="group/prev inline-flex items-center justify-center size-8 sm:w-auto sm:h-10 sm:px-3.5 rounded-full text-xs font-medium border border-border bg-card text-foreground hover:border-primary/60 hover:text-primary disabled:opacity-35 disabled:cursor-not-allowed pagination-bubble cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
                aria-label="Trang trước"
              >
                <span aria-hidden="true" className="micro-bubble-a" />
                <span aria-hidden="true" className="micro-bubble-b" />
                <ChevronLeft className="size-3.5 sm:size-4 sm:mr-1 transition-transform duration-150 group-hover/prev:-translate-x-0.5" />
                <span className="hidden sm:inline">Trước</span>
              </button>

              <div className="flex items-center gap-1.5 sm:gap-2">
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => {
                  const isActive = page === validPage
                  return (
                    <button
                      key={page}
                      type="button"
                      onClick={() => handlePageChange(page)}
                      aria-current={isActive ? "page" : undefined}
                      className={`size-8 sm:size-10 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center border cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0 ${
                        isActive
                          ? "text-[#251A14] border-[#FCE0C2]/80 font-bold pagination-bubble-active"
                          : "bg-card text-muted-foreground hover:text-foreground hover:border-primary/60 hover:bg-secondary border-border pagination-bubble"
                      }`}
                    >
                      <span aria-hidden="true" className="micro-bubble-a" />
                      <span aria-hidden="true" className="micro-bubble-b" />
                      <span>{page}</span>
                    </button>
                  )
                })}
              </div>

              <button
                type="button"
                onClick={() => handlePageChange(validPage + 1)}
                disabled={validPage >= totalPages}
                className="group/next inline-flex items-center justify-center size-8 sm:w-auto sm:h-10 sm:px-3.5 rounded-full text-xs font-semibold border border-border bg-card text-foreground hover:border-primary/60 hover:text-primary disabled:opacity-35 disabled:cursor-not-allowed pagination-bubble cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
                aria-label="Trang sau"
              >
                <span aria-hidden="true" className="micro-bubble-a" />
                <span aria-hidden="true" className="micro-bubble-b" />
                <span className="hidden sm:inline">Sau</span>
                <ChevronRight className="size-3.5 sm:size-4 sm:ml-1 transition-transform duration-150 group-hover/next:translate-x-0.5" />
              </button>
            </div>
          </nav>
        )}
      </div>
    )
  }

  const renderFeaturedSection = () => {
    if (!showFeatured || featuredProducts.length === 0 || hasActiveFilters) return null
    return (
      <FeaturedBentoShowcase
        products={featuredProducts}
        onViewAllClick={handleScrollToCatalog}
      />
    )
  }

  const renderBuffSpotlightBanner = (alwaysShow = false) => {
    if (!buffSpotlightProduct) return null
    if (!alwaysShow) {
      if (searchQuery.trim() || priceRange !== "all") return null
      if (selectedGroup !== "all" && selectedGroup !== buffSpotlightProduct.groupId) {
        return null
      }
    }

    const buffVariants = buffSpotlightProduct.variants
    const activeBuffVariant =
      buffVariants.find((v) => v.id === selectedBuffVariantId) ||
      buffVariants.find((v) => v.availableStock > 0) ||
      buffVariants[0] ||
      null
    const displayBuffPrice = activeBuffVariant
      ? activeBuffVariant.priceCents
      : getProductLowestPrice(buffSpotlightProduct)
    const displayBuffCompare = activeBuffVariant?.compareAtPriceCents ?? null

    return (
      <div className="group/flagship relative overflow-hidden rounded-2xl border border-[#EAB067]/35 bg-[#111B20] p-4 sm:p-6 shadow-[0_20px_48px_-24px_rgba(0,0,0,0.9),0_0_0_1px_rgba(234,176,103,0.08)]">
        {/* Subtle technical dot-grid + warm amber ambient corner */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-45"
          style={{
            backgroundImage:
              "radial-gradient(rgba(234,176,103,0.12) 1px, transparent 1px), radial-gradient(600px circle at 90% 10%, rgba(234,176,103,0.10), transparent 55%)",
            backgroundSize: "20px 20px, 100% 100%",
          }}
        />

        {/* Kinetic top-edge amber beam */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] overflow-hidden"
        >
          <div className="flagship-top-beam h-full w-1/3 bg-gradient-to-r from-transparent via-[#EAB067] to-transparent" />
        </div>

        <div className="relative grid gap-4 lg:grid-cols-12 lg:items-center lg:gap-6">
          {/* Left Column: Flagship Headline + Live Token Pack Selector */}
          <div className="lg:col-span-7 space-y-2.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[10.5px] sm:text-[11px] font-bold uppercase tracking-wider bg-[#EAB067]/15 text-[#EAB067] border border-[#EAB067]/35">
                <Zap className="size-3 shrink-0" aria-hidden="true" />
                <span>Auto API · Bơm 24/7</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10.5px] sm:text-[11px] font-semibold bg-[#10B981]/12 text-[#34D399] border border-[#10B981]/30">
                <span className="size-1.5 rounded-full bg-[#34D399] animate-pulse" aria-hidden="true" />
                <span>Sẵn sàng tự động</span>
              </span>
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#18252B] text-[#9BAAB2] border border-[#24353D]">
                Xử lý &lt; 30s
              </span>
            </div>

            <h2 className="font-heading font-bold text-xl sm:text-2xl lg:text-[27px] text-[#F3F6F8] tracking-tight leading-tight">
              Buff Token <span className="text-[#EAB067]">Muse AI Chính Chủ</span>
            </h2>

            <p className="text-xs sm:text-[13.5px] text-[#9BAAB2] leading-relaxed max-w-2xl">
              Nhập Mã mời Muse AI → Thanh toán VietQR → Tự động đẩy lệnh bơm trực tiếp từ{" "}
              <strong className="text-[#F3F6F8] font-medium">1B – 31B Token</strong>, không cần đợi duyệt tay.
            </p>

            {/* Interactive Quick-Pack Selector */}
            {buffVariants.length > 0 && (
              <div className="pt-1 space-y-1.5">
                <span className="block text-[10.5px] font-semibold uppercase tracking-wider text-[#9BAAB2]/80">
                  Chọn nhanh mốc gói
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {buffVariants.slice(0, 6).map((v) => {
                    const isSelected = activeBuffVariant?.id === v.id
                    const isOut = v.availableStock <= 0
                    return (
                      <button
                        key={v.id}
                        type="button"
                        disabled={isOut}
                        onClick={() => setSelectedBuffVariantId(v.id)}
                        className={`h-7 sm:h-8 px-2.5 sm:px-3 rounded-lg text-[11.5px] sm:text-xs font-medium border transition-btn cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 ${
                          isSelected
                            ? "bg-[#EAB067] text-[#0E161B] border-[#EAB067] font-bold shadow-[0_4px_14px_-4px_rgba(234,176,103,0.5)]"
                            : "bg-[#0B1216] text-[#9BAAB2] border-[#24353D] hover:border-[#EAB067]/45 hover:text-white"
                        }`}
                      >
                        {v.name}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Live Price Box + Prominent CTAs */}
          <div className="lg:col-span-5">
            <div className="rounded-xl border border-[#2C404A] bg-[#0B1216]/95 p-3.5 sm:p-4 space-y-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#9BAAB2] truncate">
                    {activeBuffVariant ? `Gói đang chọn: ${activeBuffVariant.name}` : "Giá khởi điểm tự động"}
                  </p>
                  <div
                    key={activeBuffVariant?.id || "buff-price"}
                    className="flex items-baseline gap-2 mt-0.5 animate-price-flash"
                  >
                    <span className="font-heading font-bold text-xl sm:text-2xl text-[#EAB067] tabular-nums">
                      {displayBuffPrice > 0 ? formatPrice(displayBuffPrice) : "Liên hệ"}
                    </span>
                    {displayBuffCompare && displayBuffCompare > displayBuffPrice && (
                      <span className="text-xs text-[#9BAAB2]/60 line-through tabular-nums">
                        {formatPrice(displayBuffCompare)}
                      </span>
                    )}
                  </div>
                </div>
                <span className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#18252B] border border-[#24353D] text-[10.5px] font-semibold text-[#F3F6F8]">
                  <ShieldCheck className="size-3.5 text-[#34D399]" />
                  <span>VietQR Auto</span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-2">
                <Button
                  asChild
                  className="cta-shimmer w-full h-10 sm:h-11 px-4 rounded-xl text-xs sm:text-sm font-bold bg-[#EAB067] text-[#0E161B] hover:bg-[#F4C483] shadow-[0_8px_22px_-8px_rgba(234,176,103,0.65)] active:scale-[0.98] transition-btn"
                >
                  <Link href="/buff-muse">
                    <Zap className="size-4 shrink-0" strokeWidth={2.2} />
                    <span>Buff Token ngay</span>
                    <ArrowRight className="size-4 shrink-0" strokeWidth={2.2} />
                  </Link>
                </Button>

                <Button
                  asChild
                  variant="outline"
                  className="w-full h-10 sm:h-11 px-3.5 rounded-xl text-xs sm:text-sm font-semibold border-[#24353D] bg-[#18252B] text-[#F3F6F8] hover:bg-[#1F3038] hover:border-[#EAB067]/40 active:scale-[0.98] transition-btn"
                >
                  <Link href="/muse-vip">
                    <Sparkles className="size-4 text-[#EAB067] shrink-0" strokeWidth={2} />
                    <span>Tạo Acc Chính Chủ</span>
                  </Link>
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const renderAmberDivider = () => (
    <div className="py-2 sm:py-3" aria-hidden="true">
      <div className="relative flex items-center justify-center">
        <div className="absolute inset-x-0 h-px bg-gradient-to-r from-transparent via-[#2C404A] to-transparent" />
        <div className="pointer-events-none absolute inset-x-[16%] h-px bg-gradient-to-r from-transparent via-[#EAB067]/60 to-transparent" />
        <div className="relative inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#111B20] border border-[#EAB067]/40 shadow-[0_0_24px_-6px_rgba(234,176,103,0.45)]">
          <span className="size-1.5 rounded-full bg-[#EAB067] animate-pulse shrink-0" />
          <span className="text-[10.5px] sm:text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F3F6F8] select-none">
            Kho sản phẩm &amp; Gói nâng cấp
          </span>
        </div>
      </div>
    </div>
  )

  const renderBrandMarquee = () => (
    <div className="marquee-container relative overflow-hidden rounded-xl border border-[#24353D] bg-[#0E161B] py-2">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 z-10 w-8 sm:w-12 bg-gradient-to-r from-[#0E161B] to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 z-10 w-8 sm:w-12 bg-gradient-to-l from-[#0E161B] to-transparent"
      />
      <div className="marquee-track flex flex-row flex-nowrap w-max items-center gap-2 pr-2">
        {[0, 1].map((dup) => (
          <div key={dup} className="flex items-center gap-2 shrink-0" aria-hidden={dup === 1}>
            {[
              { label: "ChatGPT", dot: "#10A37F" },
              { label: "Claude", dot: "#D97757" },
              { label: "Gemini", dot: "#4285F4" },
              { label: "Cursor", dot: "#38BDF8" },
              { label: "Muse AI", dot: "#6366F1" },
              { label: "Canva", dot: "#00C4CC" },
              { label: "YouTube", dot: "#EF4444" },
              { label: "Netflix", dot: "#E50914" },
              { label: "Spotify", dot: "#1DB954" },
              { label: "CapCut", dot: "#EAB067" },
              { label: "Notion", dot: "#E2E8F0" },
              { label: "Codex", dot: "#818CF8" },
            ].map((brand) => {
              const isBrandActive = searchQuery.trim().toLowerCase() === brand.label.toLowerCase()
              return (
                <button
                  key={`${dup}-${brand.label}`}
                  type="button"
                  tabIndex={dup === 1 ? -1 : 0}
                  onClick={() => {
                    setSelectedGroup("all")
                    setSearchQuery(isBrandActive ? "" : brand.label)
                    document.getElementById("catalog-heading")?.scrollIntoView({ behavior: "smooth", block: "start" })
                  }}
                  className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-lg border text-[11.5px] font-medium whitespace-nowrap transition-btn cursor-pointer active:scale-95 ${
                    isBrandActive
                      ? "bg-[#EAB067]/15 border-[#EAB067]/50 text-[#EAB067]"
                      : "bg-[#111B20] border-[#24353D] text-[#9BAAB2] hover:text-white hover:border-[#324852] hover:bg-[#18252B]"
                  }`}
                >
                  <span
                    className="size-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: brand.dot }}
                    aria-hidden="true"
                  />
                  <span>{brand.label}</span>
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )

  return (
    <section id="products" className="scroll-mt-36 space-y-6">
      {sidebarLayout ? (
        <>
          {renderBuffSpotlightBanner(true)}
          {renderAmberDivider()}

          <div id="catalog-heading" className="scroll-mt-36 space-y-1">
            {title ? (
              <>
                <h2 className="font-heading font-bold text-xl sm:text-2xl tracking-tight text-foreground">
                  {title}
                </h2>
                {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
              </>
            ) : null}
          </div>
          <div className="flex flex-col lg:flex-row items-start gap-6">
          {/* Mobile filter toggle (single source of truth — toggles sidebar visibility on < lg) */}
          <div className="lg:hidden w-full">
            <button
              type="button"
              onClick={() => setIsMobileFilterOpen((prev) => !prev)}
              aria-expanded={isMobileFilterOpen}
              aria-controls={`${catalogId}-sidebar-filters`}
              className="w-full min-h-[44px] flex items-center justify-between px-4 rounded-xl border border-border bg-card text-sm font-medium text-foreground hover:bg-secondary transition-btn"
            >
              <span className="flex items-center gap-2">
                <SlidersHorizontal className="size-4 text-primary" />
                <span>Bộ lọc &amp; Danh mục</span>
                {currentGroupName && (
                  <span className="px-2 py-0.5 rounded-md bg-secondary text-xs text-primary font-semibold">
                    {currentGroupName}
                  </span>
                )}
              </span>
              <ChevronDown
                className={`size-4 text-muted-foreground transition-transform duration-150 ${
                  isMobileFilterOpen ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>

          {/* Sidebar Filters (Matte Dark Pond sticky sidebar, collapsible on mobile) */}
          <aside
            id={`${catalogId}-sidebar-filters`}
            className={`w-full lg:w-64 shrink-0 lg:sticky lg:top-20 self-start space-y-5 rounded-2xl border border-[#24353D] bg-[#111B20] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] ${
              isMobileFilterOpen ? "block" : "hidden lg:block"
            }`}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#24353D]">
              <h3 className="font-semibold text-sm text-foreground flex items-center gap-2">
                <SlidersHorizontal className="size-4 text-[#EAB067]" />
                <span>Bộ lọc</span>
              </h3>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="text-xs font-semibold text-[#EAB067] hover:text-[#F4C483] transition-colors cursor-pointer"
                >
                  Đặt lại
                </button>
              )}
            </div>

            {/* In-Stock Quick Toggle */}
            <button
              type="button"
              onClick={() => setOnlyInStock((prev) => !prev)}
              aria-pressed={onlyInStock}
              className={`w-full h-9 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between transition-btn cursor-pointer ${
                onlyInStock
                  ? "bg-[#10B981]/15 border-[#10B981]/45 text-[#34D399]"
                  : "bg-[#0B1216] border-[#24353D] text-[#9BAAB2] hover:text-white hover:border-[#324852]"
              }`}
            >
              <span className="flex items-center gap-2">
                <span
                  className={`size-1.5 rounded-full ${
                    onlyInStock ? "bg-[#34D399] animate-pulse" : "bg-[#9BAAB2]/60"
                  }`}
                  aria-hidden="true"
                />
                <span>Chỉ hiện còn hàng</span>
              </span>
              <span className="text-[10.5px] opacity-80">{onlyInStock ? "BẬT" : "TẮT"}</span>
            </button>

            {/* Categories */}
            <div className="space-y-1.5">
              <span className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/75 block">
                Danh mục
              </span>
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedGroup("all")
                    setIsMobileFilterOpen(false)
                  }}
                  className={`group/item relative w-full min-h-[38px] flex items-center justify-between px-3 py-1.5 rounded-xl text-[13px] transition-ui cursor-pointer ${
                    selectedGroup === "all"
                      ? "bg-primary/14 text-primary font-semibold"
                      : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
                  }`}
                >
                  {selectedGroup === "all" && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-2 bottom-2 w-[2.5px] rounded-full bg-primary"
                    />
                  )}
                  <span className="transition-transform duration-150 group-hover/item:translate-x-0.5">
                    Tất cả
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[11px] tabular-nums ${
                      selectedGroup === "all"
                        ? "bg-primary/20 text-primary font-semibold"
                        : "text-muted-foreground/75"
                    }`}
                  >
                    {productsWithLiveStock.length}
                  </span>
                </button>
                {activeGroups.map((g) => {
                  const isSelected = selectedGroup === g.id
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        setSelectedGroup(g.id)
                        setIsMobileFilterOpen(false)
                      }}
                      className={`group/item relative w-full min-h-[38px] flex items-center justify-between px-3 py-1.5 rounded-xl text-[13px] transition-ui cursor-pointer ${
                        isSelected
                          ? "bg-primary/14 text-primary font-semibold"
                          : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
                      }`}
                    >
                      {isSelected && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-2 bottom-2 w-[2.5px] rounded-full bg-primary"
                        />
                      )}
                      <span className="truncate pr-2 text-left transition-transform duration-150 group-hover/item:translate-x-0.5">
                        {g.name}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[11px] tabular-nums shrink-0 ${
                          isSelected
                            ? "bg-primary/20 text-primary font-semibold"
                            : "text-muted-foreground/75"
                        }`}
                      >
                        {g.count}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Price Range */}
            <div className="space-y-1.5 pt-3.5 border-t border-border/70">
              <span className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/75 block">
                Khoảng giá
              </span>
              <div className="space-y-0.5">
                {(
                  [
                    { key: "all", label: "Tất cả mức giá" },
                    { key: "under_50k", label: "Dưới 50.000₫" },
                    { key: "50k_100k", label: "50.000₫ – 100.000₫" },
                    { key: "100k_200k", label: "100.000₫ – 200.000₫" },
                    { key: "above_200k", label: "Trên 200.000₫" },
                  ] as const
                ).map((opt) => {
                  const isSelected = priceRange === opt.key
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => {
                        setPriceRange(opt.key)
                        setIsMobileFilterOpen(false)
                      }}
                      className={`group/item relative w-full min-h-[36px] flex items-center gap-2.5 px-3 py-1.5 rounded-xl text-[13px] transition-ui cursor-pointer ${
                        isSelected
                          ? "bg-primary/14 text-primary font-semibold"
                          : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`size-1.5 rounded-full shrink-0 transition-colors duration-150 ${
                          isSelected
                            ? "bg-primary shadow-[0_0_8px_rgba(230,166,111,0.8)]"
                            : "bg-border group-hover/item:bg-muted-foreground"
                        }`}
                      />
                      <span className="transition-transform duration-150 group-hover/item:translate-x-0.5">
                        {opt.label}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Sort */}
            <div className="space-y-2 pt-3.5 border-t border-border/70">
              <label
                htmlFor={`${catalogId}-sidebar-sort`}
                className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/75 block"
              >
                Sắp xếp
              </label>
              <select
                id={`${catalogId}-sidebar-sort`}
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOptionKey)}
                className="w-full h-10 px-3 rounded-xl bg-background/85 border border-border hover:border-primary/45 text-foreground text-[13px] leading-normal focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30 transition-btn cursor-pointer"
              >
                <option value="default">Mặc định</option>
                <option value="price_asc">Giá: Thấp → Cao</option>
                <option value="price_desc">Giá: Cao → Thấp</option>
                <option value="name_asc">Tên: A – Z</option>
                <option value="name_desc">Tên: Z – A</option>
              </select>
            </div>
          </aside>

          {/* Right: Sticky Command-Style Search + Brand Marquee + Results + Grid */}
          <div className="flex-1 min-w-0 space-y-3.5 sm:space-y-4 w-full">
            <div className="sticky top-16 z-30 -mx-2 px-2 py-1.5 bg-[#0A1014]/95 backdrop-blur-md">
              <div className="group relative flex items-center w-full h-10 sm:h-11 rounded-xl bg-[#111B20] border border-[#24353D] shadow-[0_8px_20px_-14px_rgba(0,0,0,0.8)] hover:border-[#324852] focus-within:border-[#EAB067]/75 focus-within:shadow-[0_0_0_2px_rgba(234,176,103,0.16)] transition-[border-color,box-shadow] duration-200">
                <div className="pl-3 sm:pl-4 pr-2 sm:pr-2.5 flex items-center pointer-events-none">
                  <Search className="size-4 sm:size-[18px] text-muted-foreground group-focus-within:text-primary group-focus-within:scale-105 transition-[color,transform] duration-150" />
                </div>

                <input
                  ref={searchInputRef}
                  id={`${catalogId}-search`}
                  type="search"
                  autoComplete="off"
                  placeholder="Tìm phần mềm, AI, gói nâng cấp..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      if (searchQuery) setSearchQuery("")
                      else e.currentTarget.blur()
                    }
                  }}
                  aria-label="Tìm kiếm sản phẩm"
                  className="flex-1 min-w-0 h-full bg-transparent text-foreground text-[13.5px] sm:text-[15px] placeholder:text-muted-foreground/75 focus:outline-none pr-2 sm:pr-3 [&::-webkit-search-cancel-button]:hidden"
                />

                <div className="pr-2 sm:pr-2.5 flex items-center gap-1.5 shrink-0">
                  {searchQuery ? (
                    <>
                      <span className="inline-flex items-center px-1.5 sm:px-2 py-0.5 rounded-full text-[10.5px] sm:text-[11px] font-medium tabular-nums bg-primary/15 text-primary border border-primary/25 animate-chip-in">
                        {filteredProducts.length}
                        <span className="hidden sm:inline">&nbsp;kết quả</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery("")
                          searchInputRef.current?.focus()
                        }}
                        aria-label="Xóa từ khóa tìm kiếm"
                        className="inline-flex size-7 sm:size-8 items-center justify-center rounded-lg sm:rounded-xl text-muted-foreground hover:text-foreground hover:bg-secondary active:scale-95 transition-btn animate-chip-in cursor-pointer"
                      >
                        <X className="size-3.5 sm:size-4" />
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="hidden md:flex items-center gap-1 mr-1">
                        {["ChatGPT", "YouTube", "Canva", "Claude"].map((kw) => (
                          <button
                            key={kw}
                            type="button"
                            onClick={() => {
                              setSearchQuery(kw)
                              searchInputRef.current?.focus()
                            }}
                            className="px-2.5 py-1 rounded-full text-[11px] font-medium text-muted-foreground bg-background/70 border border-border/70 hover:text-primary hover:border-primary/40 hover:bg-primary/10 active:scale-95 transition-btn cursor-pointer"
                          >
                            {kw}
                          </button>
                        ))}
                      </div>
                      <kbd
                        title="Nhấn phím / để tìm nhanh"
                        className="hidden sm:inline-flex items-center justify-center h-6 min-w-6 px-1.5 rounded-md border border-border/90 bg-background/90 text-[11px] font-mono font-semibold text-muted-foreground/80 select-none"
                      >
                        /
                      </kbd>
                    </>
                  )}
                </div>
              </div>
            </div>

            {renderBrandMarquee()}
            {renderResultSummary()}
            {renderProductGridContent()}
          </div>
        </div>
        </>
      ) : (
        /* Home Editorial Flow: 1) Buff Spotlight Banner -> 2) Sticky Search Bar -> 3) Brand Marquee & Filters -> 4) Danh sách sản phẩm */
        <div className="space-y-3 sm:space-y-5">
          {renderBuffSpotlightBanner(true)}

          {renderAmberDivider()}

          {/* Sticky Command-Style Search Bar (solid matte rounded-xl) */}
          <div className="sticky top-16 z-30 -mx-2 px-2 py-1.5 bg-[#0A1014]/95 backdrop-blur-md">
            <div className="group relative flex items-center w-full h-10 sm:h-11 rounded-xl bg-[#111B20] border border-[#24353D] shadow-[0_8px_20px_-14px_rgba(0,0,0,0.8)] hover:border-[#324852] focus-within:border-[#EAB067]/75 focus-within:shadow-[0_0_0_2px_rgba(234,176,103,0.16)] transition-[border-color,box-shadow] duration-200">
              <div className="pl-3 sm:pl-4 pr-2 sm:pr-2.5 flex items-center pointer-events-none">
                <Search className="size-4 sm:size-[18px] text-muted-foreground group-focus-within:text-primary group-focus-within:scale-105 transition-[color,transform] duration-150" />
              </div>

              <input
                ref={searchInputRef}
                id={`${catalogId}-home-search`}
                type="search"
                autoComplete="off"
                placeholder="Tìm phần mềm, AI, gói nâng cấp..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    if (searchQuery) setSearchQuery("")
                    else e.currentTarget.blur()
                  }
                }}
                aria-label="Tìm kiếm sản phẩm"
                className="flex-1 min-w-0 h-full bg-transparent text-foreground text-[13.5px] sm:text-[15px] placeholder:text-muted-foreground/75 focus:outline-none pr-2 sm:pr-3 [&::-webkit-search-cancel-button]:hidden"
              />

              {/* Right slot: Live count + Clear when typing, or quick keywords + "/" keycap when empty */}
              <div className="pr-2 sm:pr-2.5 flex items-center gap-1.5 shrink-0">
                {searchQuery ? (
                  <>
                    <span className="inline-flex items-center px-1.5 sm:px-2 py-0.5 rounded-full text-[10.5px] sm:text-[11px] font-medium tabular-nums bg-primary/15 text-primary border border-primary/25 animate-chip-in">
                      {filteredProducts.length}
                      <span className="hidden sm:inline">&nbsp;kết quả</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery("")
                        searchInputRef.current?.focus()
                      }}
                      aria-label="Xóa từ khóa tìm kiếm"
                      className="inline-flex size-7 sm:size-8 items-center justify-center rounded-lg sm:rounded-xl text-muted-foreground hover:text-foreground hover:bg-secondary active:scale-95 transition-btn animate-chip-in cursor-pointer"
                    >
                      <X className="size-3.5 sm:size-4" />
                    </button>
                  </>
                ) : (
                  <>
                    <div className="hidden md:flex items-center gap-1 mr-1">
                      {["ChatGPT", "YouTube", "Canva", "Claude"].map((kw) => (
                        <button
                          key={kw}
                          type="button"
                          onClick={() => {
                            setSearchQuery(kw)
                            searchInputRef.current?.focus()
                          }}
                          className="px-2.5 py-1 rounded-full text-[11px] font-medium text-muted-foreground bg-background/70 border border-border/70 hover:text-primary hover:border-primary/40 hover:bg-primary/10 active:scale-95 transition-btn cursor-pointer"
                        >
                          {kw}
                        </button>
                      ))}
                    </div>
                    <kbd
                      title="Nhấn phím / để tìm nhanh"
                      className="hidden sm:inline-flex items-center justify-center h-6 min-w-6 px-1.5 rounded-md border border-border/90 bg-background/90 text-[11px] font-mono font-semibold text-muted-foreground/80 select-none"
                    >
                      /
                    </kbd>
                  </>
                )}
              </div>
            </div>
          </div>

          {renderBrandMarquee()}

          {renderFeaturedSection()}

          {/* Kiểu A: Compact 2-Tier Control Bar (Row 1: Title + Count + Filters + View Switcher | Row 2: Full-width Category Tabs) */}
          <div id="catalog-heading" className="scroll-mt-32 space-y-3 sm:space-y-4">
            {/* Row 1: Title + Inline Count Badge (left) & Filter + Grid/List Controls (right) */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {title && (
                  <h2 className="font-heading font-bold text-lg sm:text-2xl tracking-tight text-foreground truncate">
                    {title}
                  </h2>
                )}
                <span
                  key={filteredProducts.length}
                  className="inline-flex items-center h-6 px-2.5 rounded-full bg-[#111B20] border border-[#24353D] text-xs font-semibold text-[#EAB067] tabular-nums shrink-0 animate-price-flash"
                >
                  {filteredProducts.length} gói
                </span>
              </div>

              {/* Clean Price, Sort, In-Stock & View Switcher Controls */}
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setOnlyInStock((prev) => !prev)}
                  aria-pressed={onlyInStock}
                  className={`inline-flex items-center justify-center gap-1.5 h-8 sm:h-9 px-2.5 sm:px-3 rounded-xl border text-[11.5px] sm:text-sm font-medium transition-btn cursor-pointer whitespace-nowrap ${
                    onlyInStock
                      ? "bg-[#10B981]/15 border-[#10B981]/45 text-[#34D399]"
                      : "bg-[#111B20] border-[#24353D] text-[#9BAAB2] hover:text-white hover:border-[#324852]"
                  }`}
                >
                  <span
                    className={`size-1.5 rounded-full ${
                      onlyInStock ? "bg-[#34D399] animate-pulse" : "bg-[#9BAAB2]/60"
                    }`}
                    aria-hidden="true"
                  />
                  <span>Còn hàng</span>
                </button>

                <select
                  value={priceRange}
                  onChange={(e) => setPriceRange(e.target.value as PriceRangeKey)}
                  aria-label="Lọc theo mức giá"
                  className={`flex-1 sm:flex-none sm:w-auto h-8 sm:h-9 px-2.5 sm:px-3.5 rounded-xl bg-[#111B20] border text-[11.5px] sm:text-sm leading-normal focus:outline-none focus:border-[#EAB067] focus:ring-2 focus:ring-ring/30 transition-btn cursor-pointer ${
                    priceRange !== "all"
                      ? "border-[#EAB067]/60 text-[#EAB067] font-medium"
                      : "border-[#24353D] hover:border-[#324852] text-[#F3F6F8]"
                  }`}
                >
                  <option value="all">Giá: Tất cả</option>
                  <option value="under_50k">Dưới 50.000₫</option>
                  <option value="50k_100k">50k – 100k</option>
                  <option value="100k_200k">100k – 200k</option>
                  <option value="above_200k">Trên 200.000₫</option>
                </select>

                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOptionKey)}
                  aria-label="Sắp xếp sản phẩm"
                  className={`flex-1 sm:flex-none sm:w-auto h-8 sm:h-9 px-2.5 sm:px-3.5 rounded-xl bg-[#111B20] border text-[11.5px] sm:text-sm leading-normal focus:outline-none focus:border-[#EAB067] focus:ring-2 focus:ring-ring/30 transition-btn cursor-pointer ${
                    sortBy !== "default"
                      ? "border-[#EAB067]/60 text-[#EAB067] font-medium"
                      : "border-[#24353D] hover:border-[#324852] text-[#F3F6F8]"
                  }`}
                >
                  <option value="default">Mặc định</option>
                  <option value="price_asc">Giá tăng dần</option>
                  <option value="price_desc">Giá giảm dần</option>
                  <option value="name_asc">Tên A – Z</option>
                  <option value="name_desc">Tên Z – A</option>
                </select>

                {/* Grid / List View Switcher */}
                <div
                  role="group"
                  aria-label="Chế độ hiển thị"
                  className="inline-flex items-center h-8 sm:h-9 p-0.5 rounded-xl bg-[#111B20] border border-[#24353D] shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode("grid")}
                    aria-pressed={viewMode === "grid"}
                    title="Hiển thị dạng lưới"
                    className={`inline-flex items-center justify-center size-7 sm:size-8 rounded-[9px] transition-btn cursor-pointer ${
                      viewMode === "grid"
                        ? "bg-[#EAB067] text-[#0E161B] shadow-sm"
                        : "text-[#9BAAB2] hover:text-white"
                    }`}
                  >
                    <LayoutGrid className="size-3.5 sm:size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("list")}
                    aria-pressed={viewMode === "list"}
                    title="Hiển thị dạng danh sách"
                    className={`inline-flex items-center justify-center size-7 sm:size-8 rounded-[9px] transition-btn cursor-pointer ${
                      viewMode === "list"
                        ? "bg-[#EAB067] text-[#0E161B] shadow-sm"
                        : "text-[#9BAAB2] hover:text-white"
                    }`}
                  >
                    <List className="size-3.5 sm:size-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Row 2: Full-width Category Strip (zero clipping across laptop & desktop) */}
            <div className="relative min-w-0">
              <div
                ref={tabListRef}
                role="tablist"
                aria-label="Danh mục sản phẩm"
                className="relative flex items-center gap-1.5 overflow-x-auto pb-0.5 pr-8 md:pr-0 no-scrollbar"
              >
                {/* Sliding Indicator Pill */}
                <span
                  ref={tabIndicatorRef}
                  aria-hidden="true"
                  style={{ opacity: 0 }}
                  className="pointer-events-none absolute left-0 top-0 h-[32px] sm:h-[36px] rounded-xl bg-[#EAB067] shadow-[0_4px_14px_-4px_rgba(234,176,103,0.45)] transition-[transform,width,opacity] duration-[210ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                />

                <button
                  type="button"
                  role="tab"
                  data-category-tab="all"
                  aria-selected={selectedGroup === "all"}
                  onClick={() => setSelectedGroup("all")}
                  className={`relative z-10 h-[32px] sm:h-[36px] px-2.5 sm:px-3.5 rounded-xl text-[11.5px] sm:text-sm font-medium whitespace-nowrap border shrink-0 active:scale-[0.97] transition-btn cursor-pointer ${
                    selectedGroup === "all"
                      ? "text-[#0E161B] border-transparent font-bold"
                      : "bg-[#111B20] text-[#9BAAB2] hover:text-white hover:bg-[#18252B] border-[#24353D]"
                  }`}
                >
                  Tất cả ({productsWithLiveStock.length})
                </button>

                {activeGroups.map((g) => {
                  const isSelected = selectedGroup === g.id
                  return (
                    <button
                      key={g.id}
                      type="button"
                      role="tab"
                      data-category-tab={g.id}
                      aria-selected={isSelected}
                      onClick={() => setSelectedGroup(g.id)}
                      className={`relative z-10 h-[32px] sm:h-[36px] px-2.5 sm:px-3.5 rounded-xl text-[11.5px] sm:text-sm font-medium whitespace-nowrap border shrink-0 active:scale-[0.97] transition-btn cursor-pointer ${
                        isSelected
                          ? "text-[#0E161B] border-transparent font-bold"
                          : "bg-[#111B20] text-[#9BAAB2] hover:text-white hover:bg-[#18252B] border-[#24353D]"
                      }`}
                    >
                      {g.name} ({g.count})
                    </button>
                  )
                })}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-background via-background/85 to-transparent md:hidden"
              />
            </div>

            {renderResultSummary(true)}
            {renderProductGridContent()}
          </div>
        </div>
      )}

      {/* Quick-View Modal for fast variant comparison without leaving the catalog */}
      {quickViewProduct && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Xem nhanh ${quickViewProduct.name}`}
          onClick={() => setQuickViewProduct(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#060A0D]/80 backdrop-blur-sm animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-[#24353D] border-t-[#3A525E] bg-[#111B20] p-5 sm:p-6 shadow-[0_24px_60px_-16px_rgba(0,0,0,0.95)] space-y-4 animate-quick-view"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="size-11 rounded-xl bg-[#0A1014] border border-[#24353D] flex items-center justify-center shrink-0 overflow-hidden">
                  {quickViewProduct.images?.[0] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={quickViewProduct.images[0]}
                      alt=""
                      className="size-full object-cover"
                    />
                  ) : (
                    <BrandIcon name={quickViewProduct.name} className="size-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] font-medium text-[#EAB067] uppercase tracking-wider">
                    {quickViewProduct.groupName}
                  </span>
                  <h3 className="font-heading font-bold text-base sm:text-lg text-[#F3F6F8] leading-snug line-clamp-2">
                    {quickViewProduct.name}
                  </h3>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setQuickViewProduct(null)}
                aria-label="Đóng xem nhanh"
                className="size-8 rounded-lg border border-[#24353D] bg-[#18252B] text-[#9BAAB2] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            {quickViewProduct.description && (
              <p className="text-xs text-[#9BAAB2] leading-relaxed line-clamp-3">
                {quickViewProduct.description.replace(/\*\*/g, "")}
              </p>
            )}

            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9BAAB2] block">
                Các gói hiện có ({quickViewProduct.variants.length})
              </span>
              {quickViewProduct.variants.map((v) => {
                const inStock =
                  quickViewProduct.deliveryType === "contact" ||
                  quickViewProduct.fulfillmentType === "buff" ||
                  v.availableStock > 0
                return (
                  <div
                    key={v.id}
                    className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-[#24353D] bg-[#0A1014] text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Check
                        className={`size-3.5 shrink-0 ${inStock ? "text-[#34D399]" : "text-[#9BAAB2]/40"}`}
                      />
                      <span className="font-medium text-[#F3F6F8] truncate">{v.name}</span>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span
                        className={`text-[10.5px] font-medium ${
                          inStock ? "text-[#34D399]" : "text-rose-400"
                        }`}
                      >
                        {inStock ? "Còn hàng" : "Hết hàng"}
                      </span>
                      <span className="font-bold text-[#EAB067] tabular-nums">
                        {formatPrice(v.priceCents)}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>

            {quickViewProduct.warrantyTerms && (
              <div className="flex items-start gap-2 rounded-xl border border-[#24353D] bg-[#18252B]/60 p-3 text-[11.5px] text-[#9BAAB2]">
                <ShieldCheck className="size-4 text-[#EAB067] shrink-0 mt-0.5" />
                <span className="line-clamp-2">{quickViewProduct.warrantyTerms}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-dashed border-[#24353D]">
              <button
                type="button"
                onClick={() => setQuickViewProduct(null)}
                className="h-10 px-4 rounded-xl border border-[#24353D] bg-[#18252B] text-xs font-medium text-[#F3F6F8] hover:bg-[#1F3038] cursor-pointer"
              >
                Đóng
              </button>
              <Link
                href={
                  quickViewProduct.fulfillmentType === "buff" || quickViewProduct.deliveryType === "buff"
                    ? "/buff-muse"
                    : `/product/${quickViewProduct.slug}`
                }
                onClick={() => setQuickViewProduct(null)}
                className="inline-flex items-center gap-1.5 h-10 px-5 rounded-xl bg-[#EAB067] hover:bg-[#F4C483] text-xs sm:text-sm font-bold text-[#0E161B] transition-btn"
              >
                <span>Xem chi tiết &amp; Mua</span>
                <ArrowRight className="size-4" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
