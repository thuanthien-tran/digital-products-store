import { prisma, ensureDatabaseSchema } from "@/lib/db"
import { getSiteSettings } from "@/lib/settings"

/**
 * Resolve available storefront stock uniformly across serial, provider, and Buff API products.
 */
export function getStoreVariantAvailableStock(
  product: {
    deliveryType: string
    fulfillmentType?: string | null
    statusOverride?: string | null
  },
  variant: {
    provider?: string | null
    providerStock?: number | null
    isActive?: boolean
    _count: { serials: number }
  }
): number {
  const isBuffService =
    product.fulfillmentType === "buff" || product.deliveryType === "buff"
  if (isBuffService) {
    if (product.statusOverride === "out_of_stock" || variant.isActive === false) {
      return 0
    }
    return 999
  }
  if (
    variant.provider ||
    product.deliveryType === "fatcat" ||
    product.deliveryType === "dino"
  ) {
    return (variant.providerStock ?? 0) + variant._count.serials
  }
  return variant._count.serials
}

/**
 * Every Buff product card links to the single /buff-muse checkout. When at least one Buff
 * product is live, hide the stale (out_of_stock) Buff duplicates so the catalog never shows
 * a "Hết hàng" Buff card next to a working /buff-muse page.
 */
export function dedupeBuffProducts<
  T extends {
    fulfillmentType?: string | null
    deliveryType: string
    statusOverride?: string | null
    variants: unknown[]
  },
>(products: T[]): T[] {
  const isBuff = (p: T) => p.fulfillmentType === "buff" || p.deliveryType === "buff"
  const hasLiveBuff = products.some(
    (p) => isBuff(p) && p.statusOverride !== "out_of_stock" && p.variants.length > 0
  )
  if (!hasLiveBuff) return products
  return products.filter((p) => !(isBuff(p) && p.statusOverride === "out_of_stock"))
}

export async function getStoreData() {
  try {
    await ensureDatabaseSchema()
    const [groups, products, settings] = await Promise.all([
      prisma.productGroup.findMany({
        where: { visibility: "public" },
        orderBy: { sortOrder: "asc" },
      }),
      prisma.product.findMany({
        where: { 
          visibility: "public",
          editorialStatus: "published",
        },
        orderBy: [{ sortOrder: "asc" }, { updatedAt: "desc" }],
        include: {
          group: true,
          variants: {
            orderBy: { sortOrder: "asc" },
            include: {
              _count: {
                select: { serials: { where: { status: "available" } } },
              },
            },
          },
        },
      }),
      getSiteSettings(),
    ])

    return {
      settings,
      groups: groups.map((g) => ({
        id: g.id,
        name: g.name,
        badgeText: g.badgeText,
        badgeColor: g.badgeColor,
      })),
      products: dedupeBuffProducts(products).map((p) => {
        let parsedImages: string[] = []
        try {
          parsedImages = JSON.parse(p.images || "[]")
        } catch {
          parsedImages = []
        }

        let parsedHighlights: string[] = []
        try {
          parsedHighlights = JSON.parse(p.highlights || "[]")
        } catch {
          parsedHighlights = []
        }

        return {
          id: p.id,
          name: p.name,
          slug: p.slug,
          isFeatured: p.isFeatured,
          sortOrder: p.sortOrder ?? 0,
          description: p.description,
          highlights: parsedHighlights,
          images: parsedImages,
          groupId: p.groupId,
          groupName: p.group?.name || "Chưa phân loại",
          deliveryType: p.deliveryType,
          fulfillmentType: p.fulfillmentType,
          statusOverride: p.statusOverride,
          warrantyTerms: p.warrantyTerms,
          noticeNotes: p.noticeNotes,
          variants: p.variants.map((v) => ({
            id: v.id,
            name: v.name,
            priceCents: v.priceCents,
            compareAtPriceCents: v.compareAtPriceCents,
            availableStock: getStoreVariantAvailableStock(p, v),
            providerStock: v.providerStock,
          })),
        }
      }),
    }
  } catch (error) {
    console.error("Failed to load store data:", error)
    return {
      groups: [],
      products: [],
      settings: {
        siteName: process.env.NEXT_PUBLIC_STORE_NAME || "ACCGIARE",
        siteTitle: null,
        logoUrl: null,
        initials: "AG",
      },
    }
  }
}
