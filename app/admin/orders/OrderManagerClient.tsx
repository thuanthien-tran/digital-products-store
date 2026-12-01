"use client"

import { useState, useRef, useMemo } from "react"
import { useRouter } from "next/navigation"
import { formatPrice } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useToast } from "@/hooks/use-toast"
import { playOrderSound } from "@/lib/sound-notify"
import { ChatSoundToggle } from "@/components/chat/SoundControls"
import {
  Search,
  ExternalLink,
  RefreshCw,
  Trash2,
  ShieldCheck,
  Clock,
  AlertCircle,
  FileText,
  X,
  CheckCircle2,
  Ticket,
  PlusCircle,
  Wallet,
  Check,
  PackagePlus,
  Calendar,
  Copy,
  ChevronLeft,
  ChevronRight,
  Globe,
  PenLine,
  ChevronDown,
} from "lucide-react"

export interface StockImportItem {
  id: string
  importDate: string
  itemInfo: string
  quantity: number
  unitPrice: number
  totalCents: number
  note?: string | null
  createdAt: string
}

function getLocalDateKey(dateInput: Date | string): string {
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const parts = dateKey.split("-").map(Number)
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return getLocalDateKey(new Date())
  }
  const dt = new Date(parts[0], parts[1] - 1, parts[2] + deltaDays)
  return getLocalDateKey(dt)
}

function formatDateKeyVi(dateKey: string): string {
  return dateKey.split("-").reverse().join("/")
}

function formatOrderDateTimeParts(dateInput: Date | string): {
  dateKey: string
  dateStr: string
  timeStr: string
} {
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput
  if (Number.isNaN(d.getTime())) {
    return { dateKey: "", dateStr: "—", timeStr: "" }
  }
  const dateKey = getLocalDateKey(d)
  const day = String(d.getDate()).padStart(2, "0")
  const month = String(d.getMonth() + 1).padStart(2, "0")
  const year = d.getFullYear()
  const hours = String(d.getHours()).padStart(2, "0")
  const minutes = String(d.getMinutes()).padStart(2, "0")
  const seconds = String(d.getSeconds()).padStart(2, "0")
  return {
    dateKey,
    dateStr: `${day}/${month}/${year}`,
    timeStr: `${hours}:${minutes}:${seconds}`,
  }
}

type OrderSourceKind = "manual" | "web_buff" | "web_muse" | "web_package"

function classifyOrderSource(order: OrderItem): {
  kind: OrderSourceKind
  isManual: boolean
  label: string
  badgeClass: string
  accentBorderClass: string
} {
  const note = order.note || ""
  const isManual =
    order.paymentGateway === "manual_admin" ||
    note.includes("[ĐƠN BÁN NGOÀI THỦ CÔNG]") ||
    order.email.toLowerCase().endsWith("@ngoaiweb.local")

  if (isManual) {
    return {
      kind: "manual",
      isManual: true,
      label: "Ghi tay · Bán ngoài",
      badgeClass:
        "bg-amber-500/15 text-amber-300 border border-amber-500/35",
      accentBorderClass: "border-l-4 border-l-amber-400",
    }
  }

  const isBuff =
    note.includes("[AUTO_BUFF_ACCGIARE]") ||
    Boolean(order.inviteCode) ||
    order.items.some((it) => Boolean(it.inviteCode) || Boolean(it.tokenAmountB))

  if (isBuff) {
    return {
      kind: "web_buff",
      isManual: false,
      label: "Trên Web · Buff Token",
      badgeClass:
        "bg-violet-500/15 text-violet-300 border border-violet-500/35",
      accentBorderClass: "border-l-4 border-l-violet-400",
    }
  }

  if (note.includes("[MUSE_VIP]")) {
    return {
      kind: "web_muse",
      isManual: false,
      label: "Trên Web · Tạo Acc Muse",
      badgeClass: "bg-cyan-500/15 text-cyan-300 border border-cyan-500/35",
      accentBorderClass: "border-l-4 border-l-cyan-400",
    }
  }

  return {
    kind: "web_package",
    isManual: false,
    label: "Trên Web · Mua gói",
    badgeClass:
      "bg-emerald-500/15 text-emerald-300 border border-emerald-500/35",
    accentBorderClass: "border-l-4 border-l-emerald-400",
  }
}

function splitOrderNote(note?: string | null): {
  readableNote: string
  systemLog: string
  hasDateChange: boolean
} {
  if (!note) {
    return { readableNote: "", systemLog: "", hasDateChange: false }
  }
  const hasDateChange =
    note.includes("Đổi ngày") || note.includes("[ĐỔI NGÀY")
  const segments = note
    .split(/\s*\|\s*/)
    .map((s) => s.trim())
    .filter(Boolean)

  const systemParts: string[] = []
  const readableParts: string[] = []

  for (const seg of segments) {
    const isTechTag =
      seg.startsWith("[MUSE_VIP]") ||
      seg.startsWith("[AUTO_BUFF_ACCGIARE]") ||
      seg.startsWith("[ACCGIARE_ORDER:") ||
      seg.startsWith("[ĐƠN BÁN NGOÀI THỦ CÔNG]") ||
      seg.startsWith("[Nguồn:") ||
      seg.startsWith("[Đại lý:") ||
      seg.startsWith("[AccGiaRe Auto-Buff")
    if (isTechTag) {
      systemParts.push(seg)
    } else {
      readableParts.push(seg)
    }
  }

  return {
    readableNote: readableParts.join(" · "),
    systemLog: systemParts.join(" | "),
    hasDateChange,
  }
}

export interface ProductOptionVariant {
  id: string
  name: string
  priceCents: number
  availableSerials: number
}

export interface ProductOption {
  id: string
  name: string
  variants: ProductOptionVariant[]
}

export interface PaymentItem {
  id: string
  amount: number
  gateway: string | null
  transactionId?: string | null
  createdAt: string
  content?: string | null
}

export interface OrderItem {
  id: string
  code: string
  email: string
  subtotalCents?: number
  discountCents?: number
  couponCode?: string | null
  couponSnapshot?: string | null
  totalCents: number
  paidAmount?: number
  status: string
  createdAt: string
  paymentGateway: string | null
  note?: string | null
  inviteCode?: string | null
  payments?: PaymentItem[]
  items: Array<{
    name: string
    quantity?: number
    priceCents: number
    serials?: string[]
    serial: string | null
    connectionName?: string | null
    provider?: string | null
    inviteCode?: string | null
    tokenAmountB?: number | null
    buffStatus?: string | null
    buffUsedMethod?: string | null
  }>
}

export function OrderManagerClient({
  orders,
  products = [],
  initialStockImports = [],
}: {
  orders: OrderItem[]
  products?: ProductOption[]
  initialStockImports?: StockImportItem[]
}) {
  const router = useRouter()
  const { toast } = useToast()
  const [currentOrders, setCurrentOrders] = useState<OrderItem[]>(orders)
  const [stockImports, setStockImports] = useState<StockImportItem[]>(initialStockImports)
  const [activeView, setActiveView] = useState<"orders" | "imports">("orders")
  const todayDateKey = getLocalDateKey(new Date())
  const yesterdayDateKey = shiftDateKey(todayDateKey, -1)
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateKey(new Date()))
  const [showOnlySelectedOrderDate, setShowOnlySelectedOrderDate] = useState<boolean>(true)
  const [filterSource, setFilterSource] = useState<"all" | "web" | "manual">("all")
  const [showAllImportDates, setShowAllImportDates] = useState<boolean>(false)
  const [deletingImportId, setDeletingImportId] = useState<string | null>(null)
  const [confirmDeleteImport, setConfirmDeleteImport] = useState<StockImportItem | null>(null)
  const [importModal, setImportModal] = useState<{
    isOpen: boolean
    importDate: string
    itemInfo: string
    quantity: number
    unitPrice: string
    note: string
    isSubmitting: boolean
    error?: string
  }>({
    isOpen: false,
    importDate: getLocalDateKey(new Date()),
    itemInfo: "",
    quantity: 1,
    unitPrice: "",
    note: "",
    isSubmitting: false,
  })
  const [search, setSearch] = useState("")
  const [filterStatus, setFilterStatus] = useState("all")
  const [refreshing, setRefreshing] = useState(false)
  const [cleaningTests, setCleaningTests] = useState(false)

  // Modal State for Manual Order Creation (Bán Ngoài)
  const [createManualModal, setCreateManualModal] = useState<{
    isOpen: boolean
    orderDate: string
    customerName: string
    customerContact: string
    selectedVariantId: string
    customItemName: string
    quantity: number
    amountVnd: string
    paymentMethod: "bank" | "cash" | "momo" | "zalo"
    note: string
    deductSerial: boolean
    serialContent: string
    isSubmitting: boolean
    error?: string
  }>({
    isOpen: false,
    orderDate: getLocalDateKey(new Date()),
    customerName: "",
    customerContact: "",
    selectedVariantId: "",
    customItemName: "",
    quantity: 1,
    amountVnd: "",
    paymentMethod: "bank",
    note: "",
    deductSerial: false,
    serialContent: "",
    isSubmitting: false,
  })

  // Modal State for Confirming Order Deletion (prevents accidental deletion)
  const [deleteOrderModal, setDeleteOrderModal] = useState<{
    isOpen: boolean
    order: OrderItem | null
    restoreSerials: boolean
    isSubmitting: boolean
    error?: string
  }>({
    isOpen: false,
    order: null,
    restoreSerials: false,
    isSubmitting: false,
  })

  // Modal State for Moving / Backdating an Existing Order's Accounting Date
  const [changeDateModal, setChangeDateModal] = useState<{
    isOpen: boolean
    order: OrderItem | null
    orderDate: string
    isSubmitting: boolean
    error?: string
  }>({
    isOpen: false,
    order: null,
    orderDate: getLocalDateKey(new Date()),
    isSubmitting: false,
  })

  // Modal State for Manual Settlement
  const [settleModal, setSettleModal] = useState<{
    isOpen: boolean
    order: OrderItem | null
    amount: string
    reason: string
    idempotencyKey: string
    isSubmitting: boolean
    error?: string
  }>({
    isOpen: false,
    order: null,
    amount: "",
    reason: "",
    idempotencyKey: "",
    isSubmitting: false,
  })

  // Modal State for Order Cancellation
  const [cancelModal, setCancelModal] = useState<{
    isOpen: boolean
    order: OrderItem | null
    reason: string
    isSubmitting: boolean
    error?: string
  }>({
    isOpen: false,
    order: null,
    reason: "",
    isSubmitting: false,
  })

  // Modal State for Order History & Audit
  const [historyOrder, setHistoryOrder] = useState<OrderItem | null>(null)

  const isSubmittingRef = useRef(false)

  const refreshOrders = async () => {
    setRefreshing(true)
    try {
      const res = await fetch("/api/admin/orders")
      const json = await res.json()
      if (res.ok && json.success) {
        setCurrentOrders(json.orders || [])
        toast({ title: "Đã đồng bộ", description: `Đã cập nhật danh sách (${json.orders?.length || 0} đơn hàng).` })
      } else {
        toast({ title: "Lỗi", description: json.error || "Không thể đồng bộ đơn hàng", variant: "destructive" })
      }
    } catch (err: unknown) {
      toast({ title: "Lỗi mạng", description: err instanceof Error ? err.message : "Lỗi mạng", variant: "destructive" })
    } finally {
      setRefreshing(false)
    }
  }

  const handleCleanTestOrders = async () => {
    const confirmed = window.confirm("Xác nhận xóa tất cả các đơn hàng test / đơn mẫu trong hệ thống?")
    if (!confirmed) return

    setCleaningTests(true)
    try {
      const res = await fetch("/api/admin/orders", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clean_test_orders" }),
      })
      const json = await res.json()
      if (res.ok && json.success) {
        toast({ title: "Thành công", description: json.message || "Đã xóa các đơn hàng test!" })
        await refreshOrders()
      } else {
        toast({ title: "Lỗi", description: json.error || "Thao tác thất bại", variant: "destructive" })
      }
    } catch (err: unknown) {
      toast({ title: "Lỗi", description: err instanceof Error ? err.message : "Lỗi mạng", variant: "destructive" })
    } finally {
      setCleaningTests(false)
    }
  }

  const openDeleteOrderModal = (order: OrderItem) => {
    setDeleteOrderModal({
      isOpen: true,
      order,
      restoreSerials: false,
      isSubmitting: false,
      error: undefined,
    })
  }

  const handleConfirmDeleteOrder = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!deleteOrderModal.order || deleteOrderModal.isSubmitting) return

    const targetOrder = deleteOrderModal.order
    setDeleteOrderModal((prev) => ({ ...prev, isSubmitting: true, error: undefined }))

    try {
      const res = await fetch("/api/admin/orders", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: targetOrder.id,
          restoreSerials: deleteOrderModal.restoreSerials,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (res.ok && json.success) {
        toast({
          title: "Đã xóa đơn hàng",
          description: `Đã xóa vĩnh viễn đơn #${targetOrder.code} (${formatPrice(targetOrder.totalCents)})`,
        })
        setCurrentOrders((prev) => prev.filter((o) => o.id !== targetOrder.id))
        setDeleteOrderModal({
          isOpen: false,
          order: null,
          restoreSerials: false,
          isSubmitting: false,
        })
        router.refresh()
      } else {
        setDeleteOrderModal((prev) => ({
          ...prev,
          isSubmitting: false,
          error: json.error || "Không thể xóa đơn hàng",
        }))
      }
    } catch (err: unknown) {
      setDeleteOrderModal((prev) => ({
        ...prev,
        isSubmitting: false,
        error: err instanceof Error ? err.message : "Lỗi kết nối máy chủ",
      }))
    }
  }

  const openChangeDateModal = (order: OrderItem) => {
    setChangeDateModal({
      isOpen: true,
      order,
      orderDate: getLocalDateKey(order.createdAt),
      isSubmitting: false,
      error: undefined,
    })
  }

  const handleConfirmChangeDate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!changeDateModal.order || changeDateModal.isSubmitting || !changeDateModal.orderDate) return

    const targetOrder = changeDateModal.order
    setChangeDateModal((prev) => ({ ...prev, isSubmitting: true, error: undefined }))

    try {
      const res = await fetch("/api/admin/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: targetOrder.id,
          action: "update_date",
          orderDate: changeDateModal.orderDate,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (res.ok && json.success) {
        toast({
          title: "Đã cập nhật ngày ghi nhận",
          description: json.message || `Đã chuyển đơn #${targetOrder.code} sang ngày ${formatDateKeyVi(changeDateModal.orderDate)}`,
        })
        setCurrentOrders((prev) =>
          prev.map((o) =>
            o.id === targetOrder.id
              ? { ...o, createdAt: json.createdAt || `${changeDateModal.orderDate}T12:00:00+07:00` }
              : o
          )
        )
        setSelectedDate(changeDateModal.orderDate)
        setChangeDateModal({
          isOpen: false,
          order: null,
          orderDate: todayDateKey,
          isSubmitting: false,
        })
        router.refresh()
      } else {
        setChangeDateModal((prev) => ({
          ...prev,
          isSubmitting: false,
          error: json.error || "Không thể cập nhật ngày ghi nhận",
        }))
      }
    } catch (err: unknown) {
      setChangeDateModal((prev) => ({
        ...prev,
        isSubmitting: false,
        error: err instanceof Error ? err.message : "Lỗi kết nối máy chủ",
      }))
    }
  }

  const openSettleModal = (order: OrderItem) => {
    const key = `adm-pay-${order.id.slice(-6)}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    setSettleModal({
      isOpen: true,
      order,
      amount: String(order.totalCents),
      reason: "Đã nhận chuyển khoản ngân hàng",
      idempotencyKey: key,
      isSubmitting: false,
    })
  }

  const openCancelModal = (order: OrderItem) => {
    setCancelModal({
      isOpen: true,
      order,
      reason: "",
      isSubmitting: false,
    })
  }

  const handleConfirmSettlement = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmittingRef.current || !settleModal.order) return

    const parsed = Number(settleModal.amount)
    if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 1000000000) {
      toast({ title: "Lỗi", description: "Vui lòng nhập số tiền thực nhận hợp lệ (> 0 VNĐ)", variant: "destructive" })
      return
    }

    if (!settleModal.reason.trim() || settleModal.reason.trim().length < 3) {
      toast({ title: "Lỗi", description: "Vui lòng nhập lý do / mã tham chiếu đối soát (từ 3 ký tự)", variant: "destructive" })
      return
    }

    isSubmittingRef.current = true
    setSettleModal((prev) => ({ ...prev, isSubmitting: true, error: undefined }))

    try {
      const res = await fetch("/api/admin/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: settleModal.order.id,
          status: "paid",
          manualAmountReceived: parsed,
          manualReason: settleModal.reason.trim(),
          idempotencyKey: settleModal.idempotencyKey,
        }),
      })

      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || "Ghi nhận thanh toán thất bại")
      }

      playOrderSound("admin")
      toast({ title: "Ghi nhận thành công", description: `Đã cập nhật đơn #${settleModal.order.code}`, variant: "default" })
      setSettleModal((prev) => ({ ...prev, isOpen: false, isSubmitting: false }))
      router.refresh()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Đã có lỗi xảy ra"
      setSettleModal((prev) => ({ ...prev, error: msg, isSubmitting: false }))
      toast({ title: "Lỗi ghi nhận", description: msg, variant: "destructive" })
    } finally {
      isSubmittingRef.current = false
    }
  }

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmittingRef.current || !cancelModal.order) return

    isSubmittingRef.current = true
    setCancelModal((prev) => ({ ...prev, isSubmitting: true, error: undefined }))

    try {
      const res = await fetch("/api/admin/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: cancelModal.order.id,
          status: "cancelled",
          manualReason: cancelModal.reason.trim() || "Admin hủy đơn trên giao diện quản trị",
        }),
      })

      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || "Hủy đơn thất bại")
      }

      toast({ title: "Đã hủy đơn hàng", description: `Đơn #${cancelModal.order.code} đã chuyển trạng thái đã hủy`, variant: "default" })
      setCancelModal((prev) => ({ ...prev, isOpen: false, isSubmitting: false }))
      router.refresh()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Đã có lỗi xảy ra"
      setCancelModal((prev) => ({ ...prev, error: msg, isSubmitting: false }))
      toast({ title: "Lỗi hủy đơn", description: msg, variant: "destructive" })
    } finally {
      isSubmittingRef.current = false
    }
  }

  const handleCreateManualOrder = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmittingRef.current) return

    const rawAmount = parseInt(createManualModal.amountVnd.replace(/\D/g, ""), 10)
    if (!rawAmount || rawAmount <= 0) {
      setCreateManualModal((prev) => ({ ...prev, error: "Vui lòng nhập số tiền hợp lệ (> 0đ)" }))
      return
    }

    if (!createManualModal.selectedVariantId && !createManualModal.customItemName.trim()) {
      setCreateManualModal((prev) => ({
        ...prev,
        error: "Vui lòng chọn một gói sản phẩm hoặc nhập tên dịch vụ bán ngoài",
      }))
      return
    }

    isSubmittingRef.current = true
    setCreateManualModal((prev) => ({ ...prev, isSubmitting: true, error: undefined }))

    try {
      const res = await fetch("/api/admin/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderDate: createManualModal.orderDate,
          customerName: createManualModal.customerName.trim(),
          customerContact: createManualModal.customerContact.trim(),
          variantId: createManualModal.selectedVariantId || null,
          customItemName: createManualModal.customItemName.trim() || null,
          quantity: createManualModal.quantity,
          amountVnd: rawAmount,
          paymentMethod: createManualModal.paymentMethod,
          note: createManualModal.note.trim(),
          deductSerial: createManualModal.deductSerial,
          serialContent: createManualModal.serialContent.trim(),
        }),
      })

      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Không thể tạo đơn bán ngoài")
      }

      const savedDate = createManualModal.orderDate || selectedDate
      playOrderSound("admin")
      toast({
        title: "Tạo đơn thành công",
        description: json.message || "Đã ghi nhận đơn hàng và cộng vào doanh thu!",
        variant: "default",
      })

      setSelectedDate(savedDate)
      setCreateManualModal({
        isOpen: false,
        orderDate: savedDate,
        customerName: "",
        customerContact: "",
        selectedVariantId: "",
        customItemName: "",
        quantity: 1,
        amountVnd: "",
        paymentMethod: "bank",
        note: "",
        deductSerial: false,
        serialContent: "",
        isSubmitting: false,
      })

      await refreshOrders()
      router.refresh()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Đã có lỗi xảy ra"
      setCreateManualModal((prev) => ({ ...prev, error: msg, isSubmitting: false }))
      toast({ title: "Lỗi tạo đơn", description: msg, variant: "destructive" })
    } finally {
      isSubmittingRef.current = false
    }
  }

  const filteredOrders = currentOrders.filter((o) => {
    const matchSearch =
      o.code.toLowerCase().includes(search.toLowerCase()) ||
      o.email.toLowerCase().includes(search.toLowerCase()) ||
      (o.note || "").toLowerCase().includes(search.toLowerCase())
    const matchStatus = filterStatus === "all" || o.status === filterStatus
    const matchDate = !showOnlySelectedOrderDate || getLocalDateKey(o.createdAt) === selectedDate
    const sourceInfo = classifyOrderSource(o)
    const matchSource =
      filterSource === "all" ||
      (filterSource === "manual" && sourceInfo.isManual) ||
      (filterSource === "web" && !sourceInfo.isManual)
    return matchSearch && matchStatus && matchDate && matchSource
  })

  // Daily revenue & stock import calculations
  const revenueSummary = useMemo(() => {
    const paidOrders = currentOrders.filter(
      (o) => o.status === "paid" || o.status === "processing"
    )
    const totalGrossRevenue = paidOrders.reduce((sum, o) => sum + o.totalCents, 0)
    const dayGrossRevenue = paidOrders
      .filter((o) => getLocalDateKey(o.createdAt) === selectedDate)
      .reduce((sum, o) => sum + o.totalCents, 0)
    const dayImportTotal = stockImports
      .filter((s) => s.importDate === selectedDate)
      .reduce((sum, s) => sum + s.totalCents, 0)
    const dayNetRevenue = dayGrossRevenue - dayImportTotal

    return {
      totalGrossRevenue,
      dayGrossRevenue,
      dayImportTotal,
      dayNetRevenue,
    }
  }, [currentOrders, stockImports, selectedDate])

  const displayedImports = useMemo(() => {
    if (showAllImportDates) return stockImports
    return stockImports.filter((s) => s.importDate === selectedDate)
  }, [stockImports, selectedDate, showAllImportDates])

  const handleCreateStockImport = async (e: React.FormEvent) => {
    e.preventDefault()
    const itemInfo = importModal.itemInfo.trim()
    const quantity = Math.max(1, parseInt(String(importModal.quantity || 1), 10) || 1)
    const unitPrice = parseInt(importModal.unitPrice.replace(/\D/g, ""), 10)

    if (!itemInfo) {
      setImportModal((p) => ({ ...p, error: "Vui lòng nhập thông tin hàng nhập" }))
      return
    }
    if (!unitPrice || unitPrice <= 0) {
      setImportModal((p) => ({ ...p, error: "Giá nhập phải lớn hơn 0đ" }))
      return
    }

    setImportModal((p) => ({ ...p, isSubmitting: true, error: undefined }))
    try {
      const res = await fetch("/api/admin/stock-imports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          importDate: importModal.importDate,
          itemInfo,
          quantity,
          unitPrice,
          note: importModal.note.trim() || undefined,
        }),
      })
      const json = await res.json()
      if (!res.ok || !json.success) {
        setImportModal((p) => ({
          ...p,
          isSubmitting: false,
          error: json.error || "Không thể lưu phiếu nhập hàng",
        }))
        return
      }

      setStockImports((prev) => [json.item, ...prev])
      setSelectedDate(json.item.importDate)
      setImportModal({
        isOpen: false,
        importDate: json.item.importDate,
        itemInfo: "",
        quantity: 1,
        unitPrice: "",
        note: "",
        isSubmitting: false,
      })
      toast({
        title: "Đã lưu phiếu nhập hàng",
        description: `${json.item.itemInfo} (-${formatPrice(json.item.totalCents)} vào doanh thu ngày ${json.item.importDate})`,
      })
      router.refresh()
    } catch {
      setImportModal((p) => ({
        ...p,
        isSubmitting: false,
        error: "Lỗi kết nối máy chủ",
      }))
    }
  }

  const handleConfirmDeleteStockImport = async () => {
    if (!confirmDeleteImport) return
    const item = confirmDeleteImport
    setDeletingImportId(item.id)
    try {
      const res = await fetch(`/api/admin/stock-imports/${item.id}`, { method: "DELETE" })
      const json = await res.json()
      if (res.ok && json.success) {
        setStockImports((prev) => prev.filter((s) => s.id !== item.id))
        setConfirmDeleteImport(null)
        toast({
          title: "Đã xóa phiếu nhập hàng",
          description: `${item.itemInfo} (${formatPrice(item.totalCents)})`,
        })
        router.refresh()
      } else {
        toast({ title: "Lỗi", description: json.error || "Xóa thất bại", variant: "destructive" })
      }
    } catch {
      toast({ title: "Lỗi kết nối", variant: "destructive" })
    } finally {
      setDeletingImportId(null)
    }
  }

  return (
    <div className="space-y-4">
      {/* Daily Revenue & Stock Import Summary Strip */}
      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-border/70">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Calendar className="size-4 text-primary shrink-0" />
            <span className="text-xs font-semibold text-foreground mr-0.5">Sổ ngày:</span>

            <button
              type="button"
              onClick={() => setSelectedDate((prev) => shiftDateKey(prev, -1))}
              className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-background hover:bg-secondary text-muted-foreground hover:text-foreground transition-btn cursor-pointer"
              title="Lùi về ngày trước"
              aria-label="Lùi về ngày trước"
            >
              <ChevronLeft className="size-4" />
            </button>

            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value || getLocalDateKey(new Date()))}
              aria-label="Chọn ngày xem doanh thu và nhập hàng"
              className="h-8 px-2.5 rounded-lg border border-border bg-background text-xs font-medium text-foreground focus:outline-none focus:border-primary"
            />

            <button
              type="button"
              onClick={() => setSelectedDate((prev) => shiftDateKey(prev, 1))}
              className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-background hover:bg-secondary text-muted-foreground hover:text-foreground transition-btn cursor-pointer"
              title="Tiến tới ngày sau"
              aria-label="Tiến tới ngày sau"
            >
              <ChevronRight className="size-4" />
            </button>

            <button
              type="button"
              onClick={() => setSelectedDate(yesterdayDateKey)}
              className={`h-8 px-2.5 rounded-lg text-xs font-semibold border transition-btn cursor-pointer ${
                selectedDate === yesterdayDateKey
                  ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                  : "bg-background text-muted-foreground hover:text-foreground border-border"
              }`}
            >
              Hôm qua ({yesterdayDateKey.slice(8, 10)}/{yesterdayDateKey.slice(5, 7)})
            </button>

            <button
              type="button"
              onClick={() => setSelectedDate(todayDateKey)}
              className={`h-8 px-2.5 rounded-lg text-xs font-semibold border transition-btn cursor-pointer ${
                selectedDate === todayDateKey
                  ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                  : "bg-background text-muted-foreground hover:text-foreground border-border"
              }`}
            >
              Hôm nay
            </button>

            {selectedDate !== todayDateKey && (
              <span className="text-[11px] font-medium text-amber-300 bg-amber-500/10 border border-amber-500/25 px-2 py-1 rounded-lg">
                Đang xem ngày {formatDateKeyVi(selectedDate)} · Bấm Thu/Chi bên dưới sẽ tự ghi vào ngày này
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveView("orders")}
              className={`h-8 px-3 rounded-lg text-xs font-semibold border transition-btn cursor-pointer ${
                activeView === "orders"
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-background text-muted-foreground hover:text-foreground border-border"
              }`}
            >
              Danh sách đơn ({currentOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveView("imports")}
              className={`h-8 px-3 rounded-lg text-xs font-semibold border transition-btn cursor-pointer ${
                activeView === "imports"
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-background text-muted-foreground hover:text-foreground border-border"
              }`}
            >
              Sổ nhập hàng ({stockImports.length})
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl border border-border bg-background/60">
            <span className="text-muted-foreground block">Bán hàng ngày {selectedDate.split("-").reverse().join("/")}</span>
            <strong className="text-base font-bold text-foreground tabular-nums mt-0.5 block">
              {formatPrice(revenueSummary.dayGrossRevenue)}
            </strong>
          </div>
          <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/5">
            <span className="text-amber-300/90 block">Chi nhập hàng ngày đó</span>
            <strong className="text-base font-bold text-amber-300 tabular-nums mt-0.5 block">
              {revenueSummary.dayImportTotal > 0 ? `-${formatPrice(revenueSummary.dayImportTotal)}` : formatPrice(0)}
            </strong>
          </div>
          <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5">
            <span className="text-emerald-300/90 block">Doanh thu ngày (đã trừ nhập)</span>
            <strong
              className={`text-base font-bold tabular-nums mt-0.5 block ${
                revenueSummary.dayNetRevenue < 0 ? "text-rose-400" : "text-emerald-400"
              }`}
            >
              {revenueSummary.dayNetRevenue < 0
                ? `-${formatPrice(Math.abs(revenueSummary.dayNetRevenue))}`
                : formatPrice(revenueSummary.dayNetRevenue)}
            </strong>
          </div>
          <div className="p-3 rounded-xl border border-border bg-background/60">
            <span className="text-muted-foreground block">Tổng doanh thu (giữ nguyên)</span>
            <strong className="text-base font-bold text-primary tabular-nums mt-0.5 block">
              {formatPrice(revenueSummary.totalGrossRevenue)}
            </strong>
          </div>
        </div>
      </div>

      {/* Search and Filters */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          {activeView === "orders" && (
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <Input
                placeholder="Tìm theo mã đơn hoặc email..."
                className="pl-10 text-xs"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          )}

          <Button
            size="sm"
            onClick={() =>
              setImportModal((prev) => ({
                ...prev,
                isOpen: true,
                importDate: selectedDate,
                error: undefined,
              }))
            }
            className="text-xs bg-primary hover:bg-caramel-light text-primary-foreground flex items-center gap-1.5 cursor-pointer shrink-0"
            title="Ghi nhận chi phí nhập hàng theo ngày (trừ vào doanh thu ngày đó)"
          >
            <PackagePlus className="size-3.5" />
            <span>Nhập hàng theo ngày</span>
          </Button>

          <Button
            size="sm"
            onClick={() =>
              setCreateManualModal((prev) => ({
                ...prev,
                isOpen: true,
                orderDate: selectedDate,
                error: undefined,
              }))
            }
            className="text-xs bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
            title="Ghi nhận đơn bán ngoài (Zalo, Facebook, trực tiếp) để tính vào doanh thu ngày đang chọn"
          >
            <PlusCircle className="size-3.5" />
            <span>Tạo đơn bán ngoài</span>
          </Button>

          <Button
            size="sm"
            variant="outline"
            disabled={refreshing}
            onClick={refreshOrders}
            className="text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
            title="Đồng bộ đơn hàng mới nhất từ database"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>{refreshing ? "Đang đồng bộ..." : "Đồng bộ"}</span>
          </Button>

          {activeView === "orders" && (
            <Button
              size="sm"
              variant="outline"
              disabled={cleaningTests}
              onClick={handleCleanTestOrders}
              className="text-xs text-rose-400 border-rose-500/30 hover:bg-rose-500/10 flex items-center gap-1.5 cursor-pointer shrink-0"
              title="Xóa tất cả các đơn hàng test mẫu"
            >
              <Trash2 className="size-3.5" />
              <span>{cleaningTests ? "Đang xóa..." : "Xóa đơn test"}</span>
            </Button>
          )}

          <ChatSoundToggle viewer="admin" channel="order" label="Chuông đơn" />
        </div>

        {activeView === "orders" ? (
          <div className="flex flex-wrap items-center gap-2">
            {/* Date scope toggle */}
            <div className="inline-flex items-center rounded-xl border border-border/70 bg-card/60 p-0.5">
              <button
                type="button"
                onClick={() => setShowOnlySelectedOrderDate(true)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  showOnlySelectedOrderDate
                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                title="Chỉ hiển thị đơn phát sinh trong ngày đang chọn trên Sổ ngày"
              >
                Ngày {formatDateKeyVi(selectedDate)}
              </button>
              <button
                type="button"
                onClick={() => setShowOnlySelectedOrderDate(false)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  !showOnlySelectedOrderDate
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                title="Hiển thị toàn bộ đơn hàng của tất cả các ngày"
              >
                Tất cả ngày ({currentOrders.length})
              </button>
            </div>

            {/* Source filter: All / Web / Manual */}
            <div className="inline-flex items-center rounded-xl border border-border/70 bg-card/60 p-0.5">
              {[
                { id: "all" as const, label: "Tất cả nguồn" },
                { id: "web" as const, label: "Trên Web" },
                { id: "manual" as const, label: "Ghi tay" },
              ].map((src) => (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => setFilterSource(src.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    filterSource === src.id
                      ? src.id === "manual"
                        ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                        : src.id === "web"
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                        : "bg-secondary text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {src.label}
                </button>
              ))}
            </div>

            {/* Status filter */}
            {["all", "pending", "paid", "cancelled"].map((st) => (
              <button
                key={st}
                onClick={() => setFilterStatus(st)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize transition-all cursor-pointer ${
                  filterStatus === st
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "bg-card/60 text-muted-foreground hover:bg-card hover:text-foreground border border-border/60"
                }`}
              >
                {st === "all" ? "Tất cả" : st === "pending" ? "Chờ TT" : st === "paid" ? "Đã TT" : "Đã hủy"}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAllImportDates(false)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-btn cursor-pointer ${
                !showAllImportDates
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card text-muted-foreground border-border hover:text-foreground"
              }`}
            >
              Chỉ ngày {selectedDate.split("-").reverse().join("/")}
            </button>
            <button
              type="button"
              onClick={() => setShowAllImportDates(true)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-btn cursor-pointer ${
                showAllImportDates
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card text-muted-foreground border-border hover:text-foreground"
              }`}
            >
              Tất cả ngày ({stockImports.length})
            </button>
          </div>
        )}
      </div>

      {/* Stock Imports Ledger View */}
      {activeView === "imports" && (
        <div className="rounded-2xl border border-border bg-card overflow-hidden">
          <div className="px-4 py-2.5 border-b border-border bg-background/40 text-xs text-muted-foreground">
            Ghi nhận chi phí nhập hàng để trừ vào doanh thu ngày tương ứng (không tự động cộng serial vào kho — nạp tài khoản/key tại mục <strong className="text-foreground font-medium">Kho Serials</strong>).
          </div>
          {displayedImports.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground space-y-2">
              <p>Chưa có phiếu nhập hàng nào {showAllImportDates ? "" : `trong ngày ${selectedDate.split("-").reverse().join("/")}`}.</p>
              <Button
                size="sm"
                onClick={() =>
                  setImportModal((prev) => ({
                    ...prev,
                    isOpen: true,
                    importDate: selectedDate,
                    error: undefined,
                  }))
                }
                className="text-xs bg-primary text-primary-foreground hover:bg-caramel-light"
              >
                <PackagePlus className="size-3.5 mr-1.5" />
                Thêm phiếu nhập hàng
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-border bg-secondary/40 text-muted-foreground">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Ngày nhập</th>
                    <th className="py-3 px-4 font-semibold">Thông tin hàng nhập</th>
                    <th className="py-3 px-4 font-semibold text-right">SL</th>
                    <th className="py-3 px-4 font-semibold text-right">Đơn giá</th>
                    <th className="py-3 px-4 font-semibold text-right">Thành tiền</th>
                    <th className="py-3 px-4 font-semibold">Ghi chú</th>
                    <th className="py-3 px-4 font-semibold text-right">Xóa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {displayedImports.map((item) => (
                    <tr key={item.id} className="hover:bg-secondary/30">
                      <td className="py-3 px-4 font-mono text-muted-foreground whitespace-nowrap">
                        {item.importDate.split("-").reverse().join("/")}
                      </td>
                      <td className="py-3 px-4 font-semibold text-foreground">{item.itemInfo}</td>
                      <td className="py-3 px-4 text-right tabular-nums">{item.quantity}</td>
                      <td className="py-3 px-4 text-right tabular-nums text-muted-foreground">
                        {formatPrice(item.unitPrice)}
                      </td>
                      <td className="py-3 px-4 text-right font-bold tabular-nums text-amber-300">
                        -{formatPrice(item.totalCents)}
                      </td>
                      <td className="py-3 px-4 text-muted-foreground max-w-xs truncate">
                        {item.note || "—"}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={deletingImportId === item.id}
                          onClick={() => setConfirmDeleteImport(item)}
                          className="inline-flex size-8 items-center justify-center rounded-lg text-rose-400 hover:bg-rose-500/10 disabled:opacity-40 transition-btn cursor-pointer"
                          aria-label={`Xóa phiếu nhập ${item.itemInfo}`}
                          title="Xóa phiếu nhập hàng này"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Orders List */}
      <div className={activeView === "orders" ? "space-y-3" : "hidden"}>
        {filteredOrders.length === 0 ? (
          <div className="p-8 text-center text-xs text-muted-foreground rounded-2xl border border-border/80 bg-card/60 space-y-2.5">
            <p>
              Không tìm thấy đơn hàng nào{" "}
              {showOnlySelectedOrderDate
                ? `trong ngày ${formatDateKeyVi(selectedDate)}`
                : "phù hợp"}
              .
            </p>
            {showOnlySelectedOrderDate && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowOnlySelectedOrderDate(false)}
                className="text-xs cursor-pointer"
              >
                Xem tất cả ngày ({currentOrders.length} đơn)
              </Button>
            )}
          </div>
        ) : (
          filteredOrders.map((order) => {
            const sourceInfo = classifyOrderSource(order)
            const dtParts = formatOrderDateTimeParts(order.createdAt)
            const noteParts = splitOrderNote(order.note)
            const isSelectedDayOrder = dtParts.dateKey === selectedDate

            return (
              <div
                key={order.id}
                className={`p-4 sm:p-5 rounded-2xl border border-border/80 ${sourceInfo.accentBorderClass} ${
                  sourceInfo.isManual ? "bg-amber-500/[0.03]" : "bg-card/70"
                } backdrop-blur shadow-sm space-y-3 transition-colors`}
              >
                {/* Row 1: Order Code + Source Highlight + Status | Prominent Date + Price + Client Link */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 border-b border-border/50 pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(order.code)
                        toast({ title: "Đã sao chép mã đơn", description: order.code })
                      }}
                      className="inline-flex items-center gap-1 font-mono font-bold text-base text-foreground hover:text-primary transition-colors cursor-pointer"
                      title="Bấm để sao chép nhanh mã đơn"
                    >
                      <span>#{order.code}</span>
                      <Copy className="size-3.5 text-muted-foreground" />
                    </button>

                    {/* Source Highlight Badge */}
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${sourceInfo.badgeClass}`}
                    >
                      {sourceInfo.isManual ? (
                        <PenLine className="size-3 shrink-0" />
                      ) : (
                        <Globe className="size-3 shrink-0" />
                      )}
                      <span>{sourceInfo.label}</span>
                    </span>

                    {/* Order Status Badge */}
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        order.status === "paid"
                          ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                          : order.status === "pending"
                          ? "bg-amber-500/10 text-amber-400 border border-amber-500/20"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {order.status === "paid"
                        ? "Đã thanh toán"
                        : order.status === "pending"
                        ? "Chờ thanh toán"
                        : "Đã hủy"}
                    </span>

                    {order.paymentGateway && (
                      <span className="text-[10px] font-semibold text-muted-foreground bg-muted/40 px-2 py-0.5 rounded-md">
                        {order.paymentGateway === "manual_admin"
                          ? "Ghi tay Admin"
                          : order.paymentGateway}
                      </span>
                    )}

                    {noteParts.hasDateChange && (
                      <span className="text-[10px] font-semibold text-amber-300 bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 rounded-md">
                        Đã đổi ngày
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3">
                    {/* Prominent Date & Time Pill */}
                    <div
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono tabular-nums ${
                        isSelectedDayOrder
                          ? "bg-primary/10 border-primary/30 text-foreground"
                          : "bg-background/60 border-border/60 text-muted-foreground"
                      }`}
                      title={`Ngày ghi nhận: ${dtParts.dateStr} lúc ${dtParts.timeStr}`}
                    >
                      <Calendar className="size-3.5 text-primary shrink-0" />
                      <span className="font-bold text-foreground">{dtParts.dateStr}</span>
                      {dtParts.timeStr && (
                        <span className="text-muted-foreground text-[11px]">
                          · {dtParts.timeStr}
                        </span>
                      )}
                    </div>

                    {order.couponCode && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-caramel/15 text-caramel border border-caramel/30 font-mono">
                        <Ticket className="size-3" />
                        {order.couponCode} (-{formatPrice(order.discountCents || 0)})
                      </span>
                    )}

                    <div className="text-right">
                      {order.discountCents && order.discountCents > 0 ? (
                        <span className="text-[10px] text-muted-foreground line-through block tabular-nums">
                          {formatPrice(order.subtotalCents || order.totalCents)}
                        </span>
                      ) : null}
                      <span className="text-base font-black text-primary tabular-nums">
                        {formatPrice(order.totalCents)}
                      </span>
                    </div>

                    {!sourceInfo.isManual && (
                      <a
                        href={`/order/${order.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 font-semibold"
                      >
                        Trang khách <ExternalLink className="size-3" />
                      </a>
                    )}
                  </div>
                </div>

                {/* Row 2: Customer Info + Items & Clean Notes */}
                <div className="rounded-xl border border-border/60 bg-background/45 p-3.5 space-y-2.5 text-xs">
                  {/* Customer contact line */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border/40">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-muted-foreground shrink-0">
                        {sourceInfo.isManual ? "Khách / Liên hệ:" : "Email khách:"}
                      </span>
                      <span className="font-semibold text-foreground truncate">
                        {order.email}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(order.email)
                          toast({ title: "Đã sao chép email/liên hệ", description: order.email })
                        }}
                        className="text-muted-foreground hover:text-primary transition-colors cursor-pointer shrink-0"
                        title="Sao chép email/liên hệ"
                      >
                        <Copy className="size-3" />
                      </button>
                    </div>
                  </div>

                  {/* Order items */}
                  {order.items.map((it, idx) => {
                    const serialList =
                      it.serials && it.serials.length > 0
                        ? it.serials
                        : it.serial
                        ? it.serial.split("\n").filter(Boolean)
                        : []

                    return (
                      <div key={idx} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-foreground">
                            {it.name} {it.quantity && it.quantity > 1 ? `x${it.quantity}` : ""}
                          </span>
                          {(it.connectionName || it.provider) && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-500/10 text-sky-400 border border-sky-500/20">
                              Đại lý: {it.connectionName || it.provider}
                            </span>
                          )}
                          {(it.inviteCode || order.inviteCode) && (
                            <button
                              type="button"
                              onClick={() => {
                                const codeVal = it.inviteCode || order.inviteCode || ""
                                navigator.clipboard?.writeText(codeVal)
                                toast({ title: "Đã sao chép mã mời", description: codeVal })
                              }}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-500/10 text-amber-400 border border-amber-500/20 hover:bg-amber-500/20 transition-colors cursor-pointer"
                              title="Bấm để sao chép nhanh mã mời"
                            >
                              <span>
                                Mã mời: {it.inviteCode || order.inviteCode}
                                {it.tokenAmountB ? ` · ${it.tokenAmountB}B` : ""}
                              </span>
                              <Copy className="size-3" />
                            </button>
                          )}
                          {it.buffStatus === "succeeded" && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                              ✓ Đã Buff xong
                            </span>
                          )}
                          {(order.status === "paid" || order.status === "processing") &&
                            it.buffStatus &&
                            it.buffStatus !== "succeeded" && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    const res = await fetch("/api/admin/orders", {
                                      method: "PATCH",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({ orderId: order.id, action: "complete_buff" }),
                                    })
                                    if (res.ok) {
                                      toast({ title: "Đã đánh dấu hoàn tất Buff", description: `Đơn #${order.code}` })
                                      setCurrentOrders((prev) =>
                                        prev.map((o) =>
                                          o.id === order.id
                                            ? {
                                                ...o,
                                                items: o.items.map((itemRow) => ({
                                                  ...itemRow,
                                                  buffStatus: itemRow.buffStatus ? "succeeded" : itemRow.buffStatus,
                                                })),
                                              }
                                            : o
                                        )
                                      )
                                      router.refresh()
                                    }
                                  } catch {}
                                }}
                                className="px-2 py-0.5 rounded text-[10px] font-semibold bg-primary/15 text-primary border border-primary/35 hover:bg-primary/25 cursor-pointer"
                              >
                                ✓ Hoàn tất Buff
                              </button>
                            )}
                        </div>
                        {serialList.length > 0 ? (
                          <div className="flex flex-wrap gap-1 max-w-sm">
                            {serialList.map((s, sIdx) => (
                              <span
                                key={sIdx}
                                className="font-mono text-[11px] text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded truncate"
                              >
                                Key: {s}
                              </span>
                            ))}
                          </div>
                        ) : (
                          !sourceInfo.isManual && (
                            <span className="text-[11px] text-amber-400 font-medium">Chưa có serial</span>
                          )
                        )}
                      </div>
                    )
                  })}

                  {/* Clean Note & Collapsible Technical Log */}
                  {(noteParts.readableNote || noteParts.systemLog) && (
                    <div className="pt-2 border-t border-border/30 space-y-1.5">
                      {noteParts.readableNote && (
                        <div className="text-[11px] text-foreground/90 bg-muted/25 px-2.5 py-1.5 rounded-lg flex items-start gap-1.5">
                          <span className="text-primary font-bold shrink-0">Ghi chú:</span>
                          <span className="break-words">{noteParts.readableNote}</span>
                        </div>
                      )}
                      {noteParts.systemLog && (
                        <details className="group">
                          <summary className="list-none inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground hover:text-foreground cursor-pointer select-none">
                            <ChevronDown className="size-3 transition-transform group-open:rotate-180" />
                            <span>Chi tiết log hệ thống</span>
                          </summary>
                          <div className="mt-1 text-[10px] font-mono text-muted-foreground bg-muted/20 p-2 rounded-lg break-all">
                            {noteParts.systemLog}
                          </div>
                        </details>
                      )}
                    </div>
                  )}
                </div>

                {/* Row 3: Footer Status & Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {/* Status-specific advisory note */}
                  {order.status === "paid" ? (
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 rounded-lg">
                      <CheckCircle2 className="size-3.5 text-emerald-400 shrink-0" />
                      <span>Đã thanh toán · Cộng doanh thu ngày {dtParts.dateStr}</span>
                    </div>
                  ) : order.status === "cancelled" ? (
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground bg-muted/40 border border-border/50 px-2.5 py-1 rounded-lg">
                      <AlertCircle className="size-3.5 text-muted-foreground shrink-0" />
                      <span>Đơn đã hủy · Lưu vết lịch sử</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2.5 py-1 rounded-lg">
                      <Clock className="size-3.5 text-amber-400 shrink-0" />
                      <span>Chờ nhận thanh toán</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 ml-auto">
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-xs text-foreground border-border hover:bg-secondary cursor-pointer flex items-center gap-1.5 h-8 px-2.5"
                      onClick={() => setHistoryOrder(order)}
                      title="Xem chi tiết lịch sử giao dịch và đối soát"
                    >
                      <FileText className="size-3.5 text-primary" />
                      <span>Lịch sử đơn</span>
                    </Button>

                    <Button
                      size="sm"
                      variant="outline"
                      className="text-xs text-amber-300 border-amber-500/30 hover:bg-amber-500/10 cursor-pointer flex items-center gap-1.5 h-8 px-2.5"
                      onClick={() => openChangeDateModal(order)}
                      title="Đổi ngày ghi nhận doanh thu của đơn này (VD: chuyển về hôm qua)"
                    >
                      <Calendar className="size-3.5" />
                      <span>Đổi ngày</span>
                    </Button>

                    {(order.status === "pending" || order.status === "partially_paid") && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-xs text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10 cursor-pointer h-8 px-2.5 font-semibold"
                        onClick={() => openSettleModal(order)}
                      >
                        Duyệt đã TT
                      </Button>
                    )}

                    {(order.status === "pending" || order.status === "partially_paid") && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-xs text-destructive hover:bg-destructive/10 cursor-pointer h-8 px-2.5"
                        onClick={() => openCancelModal(order)}
                      >
                        Hủy đơn
                      </Button>
                    )}

                    <Button
                      size="sm"
                      variant="outline"
                      className="text-xs text-rose-400 border-rose-500/30 hover:bg-rose-500/10 cursor-pointer flex items-center gap-1 h-8 px-2.5"
                      title="Xóa đơn hàng này (có bước xác nhận trước khi xóa)"
                      onClick={() => openDeleteOrderModal(order)}
                    >
                      <Trash2 className="size-3.5" />
                      <span>Xóa đơn</span>
                    </Button>
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Manual Settlement Modal */}
      {settleModal.isOpen && settleModal.order && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div>
                <h3 className="font-bold text-sm text-foreground">Ghi Nhận Thanh Toán Thủ Công</h3>
                <p className="text-[11px] text-muted-foreground">Đơn #{settleModal.order.code} · {settleModal.order.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setSettleModal((prev) => ({ ...prev, isOpen: false }))}
                className="text-muted-foreground hover:text-foreground text-sm font-bold"
              >
                ✕
              </button>
            </div>

            {/* Financial Overview (For info only - never prefilled as proof of payment) */}
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-border/60 bg-background/50 p-3 text-center text-xs">
              <div>
                <span className="text-muted-foreground text-[10px] block">Tổng đơn</span>
                <span className="font-bold text-foreground">{formatPrice(settleModal.order.totalCents)}</span>
              </div>
              <div>
                <span className="text-muted-foreground text-[10px] block">Đã ghi nhận</span>
                <span className="font-bold text-emerald-400">{formatPrice(settleModal.order.paidAmount || 0)}</span>
              </div>
              <div>
                <span className="text-muted-foreground text-[10px] block">Còn thiếu</span>
                <span className="font-bold text-amber-400">
                  {formatPrice(Math.max(0, settleModal.order.totalCents - (settleModal.order.paidAmount || 0)))}
                </span>
              </div>
            </div>

            {settleModal.error && (
              <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-xs">
                {settleModal.error}
              </div>
            )}

            <form onSubmit={handleConfirmSettlement} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">
                  Số tiền thực nhận (VNĐ) <span className="text-destructive">*</span>
                </label>
                <Input
                  type="number"
                  placeholder="Ví dụ: 50000"
                  required
                  min={1000}
                  max={1000000000}
                  value={settleModal.amount}
                  onChange={(e) => setSettleModal((prev) => ({ ...prev, amount: e.target.value }))}
                  className="text-xs font-mono"
                  disabled={settleModal.isSubmitting}
                />
                <span className="text-[10px] text-muted-foreground">
                  Nhập chính xác số tiền khách đã chuyển khoản thực tế.
                </span>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">
                  Lý do / Mã tham chiếu đối soát <span className="text-destructive">*</span>
                </label>
                <Input
                  type="text"
                  placeholder="Nhập mã giao dịch ngân hàng hoặc lý do đối soát..."
                  required
                  value={settleModal.reason}
                  onChange={(e) => setSettleModal((prev) => ({ ...prev, reason: e.target.value }))}
                  className="text-xs"
                  disabled={settleModal.isSubmitting}
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={settleModal.isSubmitting}
                  onClick={() => setSettleModal((prev) => ({ ...prev, isOpen: false }))}
                >
                  Hủy bỏ
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={settleModal.isSubmitting}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                >
                  {settleModal.isSubmitting ? "Đang xử lý..." : "Xác nhận ghi nhận"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cancellation Modal */}
      {cancelModal.isOpen && cancelModal.order && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div>
                <h3 className="font-bold text-sm text-foreground">Xác Nhận Hủy Đơn Hàng</h3>
                <p className="text-[11px] text-muted-foreground">Đơn #{cancelModal.order.code} · {cancelModal.order.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setCancelModal((prev) => ({ ...prev, isOpen: false }))}
                className="text-muted-foreground hover:text-foreground text-sm font-bold"
              >
                ✕
              </button>
            </div>

            {cancelModal.error && (
              <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-xs">
                {cancelModal.error}
              </div>
            )}

            <form onSubmit={handleConfirmCancel} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">Lý do hủy đơn</label>
                <Input
                  type="text"
                  placeholder="Nhập lý do hủy (khách yêu cầu, hết hạn chuyển khoản...)"
                  value={cancelModal.reason}
                  onChange={(e) => setCancelModal((prev) => ({ ...prev, reason: e.target.value }))}
                  className="text-xs"
                  disabled={cancelModal.isSubmitting}
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={cancelModal.isSubmitting}
                  onClick={() => setCancelModal((prev) => ({ ...prev, isOpen: false }))}
                >
                  Quay lại
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  variant="destructive"
                  disabled={cancelModal.isSubmitting}
                >
                  {cancelModal.isSubmitting ? "Đang xử lý..." : "Xác nhận hủy đơn"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Order History & Audit Trail Modal */}
      {historyOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-5">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="size-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
                  <FileText className="size-4" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-foreground flex items-center gap-2">
                    <span>Lịch Sử Đơn Hàng #{historyOrder.code}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        historyOrder.status === "paid"
                          ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                          : historyOrder.status === "pending"
                          ? "bg-amber-500/15 text-amber-400 border border-amber-500/30"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {historyOrder.status === "paid"
                        ? "Đã thanh toán"
                        : historyOrder.status === "pending"
                        ? "Chờ thanh toán"
                        : "Đã hủy"}
                    </span>
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Tạo lúc: {new Date(historyOrder.createdAt).toLocaleString("vi-VN")} · Khách: {historyOrder.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOrder(null)}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
              >
                <X className="size-4" />
              </button>
            </div>

            {/* Immutability Audit Banner for Paid Orders */}
            {historyOrder.status === "paid" && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 flex items-start gap-3 text-xs">
                <ShieldCheck className="size-4 text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <span className="font-bold text-emerald-300 block">Bảo vệ tính toàn vẹn kiểm toán (Audit Trail)</span>
                  <p className="text-muted-foreground leading-relaxed text-[11.5px]">
                    Đơn hàng đã được xác nhận thanh toán đủ và tài khoản đã được bàn giao đến khách hàng. Theo tiêu chuẩn quản lý thương mại điện tử, đơn hàng này đã chốt sổ và bị <strong>vô hiệu hóa mọi thao tác chỉnh sửa hoặc hủy đơn</strong> nhằm bảo đảm an toàn kế toán và dòng tiền.
                  </p>
                </div>
              </div>
            )}

            {/* Payment Transactions History */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                <span>Nhật ký thanh toán ({historyOrder.payments?.length || 0} giao dịch)</span>
                <span className="text-primary tabular-nums font-bold text-sm">
                  Tổng nhận: {formatPrice(historyOrder.paidAmount || (historyOrder.status === "paid" ? historyOrder.totalCents : 0))} / {formatPrice(historyOrder.totalCents)}
                </span>
              </h4>

              {historyOrder.payments && historyOrder.payments.length > 0 ? (
                <div className="space-y-2">
                  {historyOrder.payments.map((p, pIdx) => (
                    <div
                      key={p.id || pIdx}
                      className="p-3 rounded-xl border border-border/70 bg-background/60 text-xs space-y-1 font-mono"
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span className="text-emerald-400">+{formatPrice(p.amount)}</span>
                        <span className="text-muted-foreground text-[11px] font-normal">
                          {new Date(p.createdAt).toLocaleString("vi-VN")}
                        </span>
                      </div>
                      <div className="text-[11px] text-muted-foreground flex flex-wrap gap-2">
                        <span>Cổng: <strong className="text-foreground">{p.gateway}</strong></span>
                        {p.transactionId && <span>Mã GD: <strong className="text-foreground">{p.transactionId}</strong></span>}
                      </div>
                      {p.content && (
                        <div className="text-[11px] text-muted-foreground/90 break-all bg-secondary/40 p-1.5 rounded">
                          Nội dung: {p.content}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-3 rounded-xl border border-border/50 bg-background/40 text-xs text-muted-foreground text-center">
                  {historyOrder.status === "paid"
                    ? "Đơn đã ghi nhận thanh toán đầy đủ."
                    : "Chưa ghi nhận biến động giao dịch nào."}
                </div>
              )}
            </div>

            {/* Delivered Items & Credentials */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Sản phẩm &amp; Tài khoản bàn giao
              </h4>
              <div className="space-y-2.5">
                {historyOrder.items.map((it, idx) => {
                  const serialList =
                    it.serials && it.serials.length > 0
                      ? it.serials
                      : it.serial
                      ? it.serial.split("\n").filter(Boolean)
                      : []

                  return (
                    <div key={idx} className="p-3.5 rounded-xl border border-border/80 bg-background/50 space-y-2 text-xs">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 font-bold text-foreground">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{it.name} {it.quantity && it.quantity > 1 ? `x${it.quantity}` : ""}</span>
                          {(it.connectionName || it.provider) && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-500/10 text-sky-400 border border-sky-500/20">
                              Đại lý: {it.connectionName || it.provider}
                            </span>
                          )}
                        </div>
                        <span className="text-primary tabular-nums font-bold">{formatPrice(it.priceCents)}</span>
                      </div>

                      {serialList.length > 0 ? (
                        <div className="space-y-1.5 pt-1">
                          <span className="text-[11px] text-muted-foreground font-semibold block">Tài khoản / Key đã xuất:</span>
                          {serialList.map((s, sIdx) => (
                            <div
                              key={sIdx}
                              className="font-mono text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 p-2 rounded-lg break-all select-all flex items-center justify-between"
                            >
                              <span>{s}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="text-amber-400 text-[11px] italic">Chưa bàn giao tài khoản</span>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Invite Code Highlight Box if present */}
            {(historyOrder.inviteCode || historyOrder.items.some((it) => it.inviteCode)) && (
              <div className="space-y-1.5 p-3 rounded-xl border border-amber-500/30 bg-amber-500/10">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                    Mã Mời (Invite Code Muse AI)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const code = historyOrder.inviteCode || historyOrder.items.find((it) => it.inviteCode)?.inviteCode || ""
                      if (code) {
                        navigator.clipboard.writeText(code)
                        toast({ title: "Đã sao chép mã mời!", description: code })
                      }
                    }}
                    className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-[11px] font-semibold transition-colors cursor-pointer"
                  >
                    Sao chép mã
                  </button>
                </div>
                <p className="font-mono text-base font-extrabold text-amber-300 tracking-wider">
                  {historyOrder.inviteCode || historyOrder.items.find((it) => it.inviteCode)?.inviteCode}
                </p>
              </div>
            )}

            {/* System Note */}
            {historyOrder.note && (
              <div className="space-y-1">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Ghi chú hệ thống &amp; Đại lý</h4>
                <div className="p-2.5 rounded-lg border border-border bg-secondary/30 text-xs text-muted-foreground font-mono whitespace-pre-wrap break-all">
                  {historyOrder.note}
                </div>
              </div>
            )}

            {/* Footer */}
            <div className="flex items-center justify-between pt-3 border-t border-border/60 text-xs">
              <a
                href={`/order/${historyOrder.id}`}
                target="_blank"
                rel="noreferrer"
                className="text-primary hover:underline flex items-center gap-1 font-semibold"
              >
                Mở trang khách đối soát <ExternalLink className="size-3" />
              </a>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setHistoryOrder(null)}
              >
                Đóng
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: TẠO ĐƠN BÁN NGOÀI (THỦ CÔNG) */}
      {createManualModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in-0 duration-200">
          <div className="w-full max-w-xl rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                  <Wallet className="size-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-foreground">Ghi Nhận Đơn Bán Ngoài</h3>
                  <p className="text-[11px] text-muted-foreground">
                    Tạo đơn thành công &amp; cộng trực tiếp vào Tổng Doanh Thu Admin
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCreateManualModal((prev) => ({ ...prev, isOpen: false }))}
                className="text-muted-foreground hover:text-foreground p-1 rounded-lg hover:bg-secondary transition-colors cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <form onSubmit={handleCreateManualOrder} className="space-y-4">
              {createManualModal.error && (
                <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400 text-xs flex items-center gap-2">
                  <AlertCircle className="size-4 shrink-0" />
                  <span>{createManualModal.error}</span>
                </div>
              )}

              {/* Chọn ngày ghi nhận doanh thu (cho phép quay lại ngày trước / hôm qua) */}
              <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="manual-order-date" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <Calendar className="size-3.5 text-emerald-400" />
                    <span>Ngày ghi nhận doanh thu (Thu) <span className="text-rose-400">*</span></span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCreateManualModal((p) => ({ ...p, orderDate: shiftDateKey(p.orderDate, -1) }))}
                      className="px-2 py-1 rounded-lg border border-border bg-background hover:bg-secondary text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      ◀ Ngày trước
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreateManualModal((p) => ({ ...p, orderDate: yesterdayDateKey }))}
                      className={`px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                        createManualModal.orderDate === yesterdayDateKey
                          ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                          : "border-border bg-background hover:bg-secondary text-muted-foreground"
                      }`}
                    >
                      Hôm qua
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreateManualModal((p) => ({ ...p, orderDate: todayDateKey }))}
                      className={`px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                        createManualModal.orderDate === todayDateKey
                          ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                          : "border-border bg-background hover:bg-secondary text-muted-foreground"
                      }`}
                    >
                      Hôm nay
                    </button>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <Input
                    id="manual-order-date"
                    type="date"
                    required
                    value={createManualModal.orderDate}
                    onChange={(e) =>
                      setCreateManualModal((p) => ({
                        ...p,
                        orderDate: e.target.value || todayDateKey,
                      }))
                    }
                    className="text-xs h-9 sm:max-w-[200px] bg-background"
                  />
                  <span className="text-xs text-muted-foreground">
                    Cộng vào ngày <strong className="text-foreground">{formatDateKeyVi(createManualModal.orderDate)}</strong>:{" "}
                    <strong className="text-emerald-400 tabular-nums">
                      +{formatPrice(parseInt(createManualModal.amountVnd.replace(/\D/g, ""), 10) || 0)}
                    </strong>
                  </span>
                </div>
              </div>

              {/* Thông tin khách hàng */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground">Tên khách / Người mua</label>
                  <Input
                    placeholder="VD: Anh Nam Zalo..."
                    value={createManualModal.customerName}
                    onChange={(e) => setCreateManualModal((p) => ({ ...p, customerName: e.target.value }))}
                    className="text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground">SĐT / Zalo / Email liên hệ</label>
                  <Input
                    placeholder="VD: 0987654321 hoặc zalo"
                    value={createManualModal.customerContact}
                    onChange={(e) => setCreateManualModal((p) => ({ ...p, customerContact: e.target.value }))}
                    className="text-xs"
                  />
                </div>
              </div>

              {/* Chọn gói sản phẩm có sẵn hoặc tự nhập */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                  <span>Chọn sản phẩm trong kho (Tùy chọn)</span>
                  <span className="text-[10px] text-muted-foreground font-normal">Tự điền giá bán khi chọn</span>
                </label>
                <select
                  value={createManualModal.selectedVariantId}
                  onChange={(e) => {
                    const vId = e.target.value
                    if (!vId) {
                      setCreateManualModal((p) => ({
                        ...p,
                        selectedVariantId: "",
                        deductSerial: false,
                      }))
                      return
                    }
                    let foundName = ""
                    let foundPrice = 0
                    for (const p of products) {
                      const v = p.variants.find((x) => x.id === vId)
                      if (v) {
                        foundName = `${p.name} (${v.name})`
                        foundPrice = v.priceCents
                        break
                      }
                    }
                    setCreateManualModal((p) => ({
                      ...p,
                      selectedVariantId: vId,
                      customItemName: foundName,
                      amountVnd: foundPrice > 0 ? (foundPrice * p.quantity).toLocaleString("vi-VN") : p.amountVnd,
                    }))
                  }}
                  className="w-full p-2.5 rounded-xl border border-border bg-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value="">-- Tự nhập tên &amp; giá tự do bên dưới --</option>
                  {products.map((p) => (
                    <optgroup key={p.id} label={p.name}>
                      {p.variants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} — {v.priceCents.toLocaleString("vi-VN")}đ {v.availableSerials > 0 ? `(Kho sẵn: ${v.availableSerials})` : ""}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              {/* Tên dịch vụ hiển thị */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">
                  Tên gói / Dịch vụ bán ngoài <span className="text-rose-400">*</span>
                </label>
                <Input
                  placeholder="VD: Canva Pro 1 Năm hoặc Buff 10B Token..."
                  value={createManualModal.customItemName}
                  onChange={(e) => setCreateManualModal((p) => ({ ...p, customItemName: e.target.value }))}
                  required
                  className="text-xs"
                />
              </div>

              {/* Số lượng & Số tiền thực thu */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground">Số lượng</label>
                  <Input
                    type="number"
                    min={1}
                    max={100}
                    value={createManualModal.quantity}
                    onChange={(e) => {
                      const q = Math.max(1, parseInt(e.target.value, 10) || 1)
                      setCreateManualModal((p) => ({ ...p, quantity: q }))
                    }}
                    className="text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground">
                    Số tiền thực thu (VND) <span className="text-rose-400">*</span>
                  </label>
                  <div className="relative">
                    <Input
                      placeholder="VD: 50.000"
                      value={createManualModal.amountVnd}
                      onChange={(e) => {
                        const num = e.target.value.replace(/\D/g, "")
                        setCreateManualModal((p) => ({
                          ...p,
                          amountVnd: num ? parseInt(num, 10).toLocaleString("vi-VN") : "",
                        }))
                      }}
                      required
                      className="text-xs font-bold text-emerald-400 pr-8"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                      đ
                    </span>
                  </div>
                </div>
              </div>

              {/* Hình thức thanh toán */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Hình thức thanh toán thực tế</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { id: "bank", label: "Chuyển khoản" },
                      { id: "cash", label: "Tiền mặt" },
                      { id: "momo", label: "Momo / Ví" },
                      { id: "zalo", label: "ZaloPay" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setCreateManualModal((p) => ({ ...p, paymentMethod: m.id }))}
                      className={`p-2 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                        createManualModal.paymentMethod === m.id
                          ? "bg-primary/10 border-primary text-primary font-bold shadow-xs"
                          : "border-border bg-background hover:bg-secondary text-muted-foreground"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tùy chọn trừ kho serials */}
              {createManualModal.selectedVariantId && (
                <div className="p-3 rounded-xl border border-border/80 bg-secondary/20 space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-foreground">
                    <input
                      type="checkbox"
                      checked={createManualModal.deductSerial}
                      onChange={(e) =>
                        setCreateManualModal((p) => ({ ...p, deductSerial: e.target.checked }))
                      }
                      className="size-4 rounded text-primary focus:ring-primary cursor-pointer"
                    />
                    <span>Tự động xuất &amp; trừ 1 serial có sẵn trong kho của gói này</span>
                  </label>
                  <p className="text-[11px] text-muted-foreground">
                    Nếu bạn đã gửi tài khoản cho khách ngoài chat và không muốn trừ kho trên web, hãy bỏ tick ô này.
                  </p>
                </div>
              )}

              {/* Tùy chọn lưu tài khoản đã cấp cho khách để lưu vết */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                  <span>Thông tin tài khoản / Serial đã gửi cho khách (Tùy chọn)</span>
                  <span className="text-[10px] text-muted-foreground font-normal">Lưu vết để bảo hành</span>
                </label>
                <textarea
                  rows={2}
                  placeholder="VD: user@email.com|pass123 hoặc Mã mời Muse: 0FBALX..."
                  value={createManualModal.serialContent}
                  onChange={(e) => setCreateManualModal((p) => ({ ...p, serialContent: e.target.value }))}
                  className="w-full p-2.5 rounded-xl border border-border bg-background text-foreground text-xs font-mono placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary resize-none"
                />
              </div>

              {/* Ghi chú thêm */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">Ghi chú đối soát</label>
                <Input
                  placeholder="VD: Bán qua Zalo cá nhân, đã nhận tiền vào Techcombank..."
                  value={createManualModal.note}
                  onChange={(e) => setCreateManualModal((p) => ({ ...p, note: e.target.value }))}
                  className="text-xs"
                />
              </div>

              {/* Action buttons */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border/60">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={createManualModal.isSubmitting}
                  onClick={() => setCreateManualModal((prev) => ({ ...prev, isOpen: false }))}
                  className="text-xs cursor-pointer"
                >
                  Hủy bỏ
                </Button>

                <Button
                  type="submit"
                  size="sm"
                  disabled={createManualModal.isSubmitting}
                  className="text-xs bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 cursor-pointer"
                >
                  {createManualModal.isSubmitting ? (
                    <>
                      <RefreshCw className="size-3.5 animate-spin" />
                      <span>Đang lưu...</span>
                    </>
                  ) : (
                    <>
                      <Check className="size-3.5" />
                      <span>Xác nhận &amp; Cộng doanh thu</span>
                    </>
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Nhập hàng theo ngày */}
      {importModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <div className="flex items-center gap-2">
                <PackagePlus className="size-4 text-primary" />
                <h2 className="text-sm font-bold text-foreground">Nhập hàng theo ngày</h2>
              </div>
              <button
                type="button"
                onClick={() => setImportModal((p) => ({ ...p, isOpen: false }))}
                className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
                aria-label="Đóng"
              >
                <X className="size-4" />
              </button>
            </div>

            <form onSubmit={handleCreateStockImport} className="p-5 space-y-4 text-xs">
              {importModal.error && (
                <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 font-medium flex items-center gap-2">
                  <AlertCircle className="size-4 shrink-0" />
                  <span>{importModal.error}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="import-date" className="font-semibold text-foreground block">
                    Ngày nhập hàng (Chi) *
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setImportModal((p) => ({ ...p, importDate: shiftDateKey(p.importDate, -1) }))}
                      className="px-2 py-1 rounded-lg border border-border bg-background hover:bg-secondary text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      ◀ Ngày trước
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportModal((p) => ({ ...p, importDate: yesterdayDateKey }))}
                      className={`px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                        importModal.importDate === yesterdayDateKey
                          ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                          : "border-border bg-background hover:bg-secondary text-muted-foreground"
                      }`}
                    >
                      Hôm qua
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportModal((p) => ({ ...p, importDate: todayDateKey }))}
                      className={`px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                        importModal.importDate === todayDateKey
                          ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                          : "border-border bg-background hover:bg-secondary text-muted-foreground"
                      }`}
                    >
                      Hôm nay
                    </button>
                  </div>
                </div>
                <Input
                  id="import-date"
                  type="date"
                  value={importModal.importDate}
                  onChange={(e) => setImportModal((p) => ({ ...p, importDate: e.target.value || todayDateKey }))}
                  required
                  className="text-xs h-10"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="import-info" className="font-semibold text-foreground block">
                  Thông tin hàng nhập *
                </label>
                <Input
                  id="import-info"
                  placeholder="VD: 50 slot Canva Pro, Nạp ví đại lý FatCat..."
                  value={importModal.itemInfo}
                  onChange={(e) => setImportModal((p) => ({ ...p, itemInfo: e.target.value }))}
                  required
                  className="text-xs h-10"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="import-qty" className="font-semibold text-foreground block">
                    Số lượng *
                  </label>
                  <Input
                    id="import-qty"
                    type="number"
                    min={1}
                    value={importModal.quantity}
                    onChange={(e) =>
                      setImportModal((p) => ({
                        ...p,
                        quantity: Math.max(1, parseInt(e.target.value || "1", 10) || 1),
                      }))
                    }
                    required
                    className="text-xs h-10 tabular-nums"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="import-price" className="font-semibold text-foreground block">
                    Đơn giá (VNĐ) *
                  </label>
                  <Input
                    id="import-price"
                    type="number"
                    min={1}
                    placeholder="VD: 20000"
                    value={importModal.unitPrice}
                    onChange={(e) => setImportModal((p) => ({ ...p, unitPrice: e.target.value }))}
                    required
                    className="text-xs h-10 tabular-nums"
                  />
                </div>
              </div>

              {/* Preview total deduction */}
              <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/5 flex items-center justify-between">
                <span className="text-muted-foreground">Trừ vào doanh thu ngày {importModal.importDate.split("-").reverse().join("/")}:</span>
                <strong className="text-sm font-bold text-amber-300 tabular-nums">
                  -{formatPrice(
                    Math.max(1, importModal.quantity) *
                      (parseInt(importModal.unitPrice.replace(/\D/g, ""), 10) || 0)
                  )}
                </strong>
              </div>

              <div className="space-y-1">
                <label htmlFor="import-note" className="font-semibold text-foreground block">
                  Ghi chú
                </label>
                <Input
                  id="import-note"
                  placeholder="VD: Chuyển khoản cho NCC A..."
                  value={importModal.note}
                  onChange={(e) => setImportModal((p) => ({ ...p, note: e.target.value }))}
                  className="text-xs h-10"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={importModal.isSubmitting}
                  onClick={() => setImportModal((p) => ({ ...p, isOpen: false }))}
                  className="text-xs cursor-pointer"
                >
                  Hủy
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={importModal.isSubmitting}
                  className="text-xs bg-primary text-primary-foreground hover:bg-caramel-light cursor-pointer"
                >
                  {importModal.isSubmitting ? "Đang lưu..." : "Lưu phiếu nhập"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Đổi ngày ghi nhận doanh thu của đơn hàng */}
      {changeDateModal.isOpen && changeDateModal.order && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <div className="flex items-center gap-2">
                <Calendar className="size-4 text-amber-400" />
                <div>
                  <h2 className="text-sm font-bold text-foreground">
                    Đổi Ngày Ghi Nhận Đơn #{changeDateModal.order.code}
                  </h2>
                  <p className="text-[11px] text-muted-foreground">
                    Chuyển doanh thu {formatPrice(changeDateModal.order.totalCents)} sang đúng ngày bán thực tế
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setChangeDateModal((p) => ({ ...p, isOpen: false }))}
                className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary cursor-pointer"
                aria-label="Đóng"
              >
                <X className="size-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmChangeDate} className="p-5 space-y-4 text-xs">
              {changeDateModal.error && (
                <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 font-medium flex items-center gap-2">
                  <AlertCircle className="size-4 shrink-0" />
                  <span>{changeDateModal.error}</span>
                </div>
              )}

              <div className="p-3 rounded-xl border border-border/70 bg-background/60 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Ngày đang ghi nhận:</span>
                  <strong className="text-foreground font-mono">
                    {new Date(changeDateModal.order.createdAt).toLocaleString("vi-VN")}
                  </strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Giá trị đơn:</span>
                  <strong className="text-primary font-mono">{formatPrice(changeDateModal.order.totalCents)}</strong>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="change-order-date" className="font-semibold text-foreground">
                    Chọn ngày ghi nhận mới *
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setChangeDateModal((p) => ({ ...p, orderDate: shiftDateKey(p.orderDate, -1) }))}
                      className="px-2 py-1 rounded-lg border border-border bg-background hover:bg-secondary text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      ◀ Ngày trước
                    </button>
                    <button
                      type="button"
                      onClick={() => setChangeDateModal((p) => ({ ...p, orderDate: yesterdayDateKey }))}
                      className={`px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                        changeDateModal.orderDate === yesterdayDateKey
                          ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                          : "border-border bg-background hover:bg-secondary text-muted-foreground"
                      }`}
                    >
                      Hôm qua
                    </button>
                    <button
                      type="button"
                      onClick={() => setChangeDateModal((p) => ({ ...p, orderDate: todayDateKey }))}
                      className={`px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                        changeDateModal.orderDate === todayDateKey
                          ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                          : "border-border bg-background hover:bg-secondary text-muted-foreground"
                      }`}
                    >
                      Hôm nay
                    </button>
                  </div>
                </div>
                <Input
                  id="change-order-date"
                  type="date"
                  required
                  value={changeDateModal.orderDate}
                  onChange={(e) => setChangeDateModal((p) => ({ ...p, orderDate: e.target.value || todayDateKey }))}
                  className="text-xs h-10"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={changeDateModal.isSubmitting}
                  onClick={() => setChangeDateModal((p) => ({ ...p, isOpen: false }))}
                  className="text-xs cursor-pointer"
                >
                  Hủy
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={changeDateModal.isSubmitting}
                  className="text-xs bg-amber-500 hover:bg-amber-400 text-black font-bold cursor-pointer"
                >
                  {changeDateModal.isSubmitting
                    ? "Đang lưu..."
                    : `Chuyển sang ngày ${formatDateKeyVi(changeDateModal.orderDate)}`}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Xác nhận xóa đơn hàng (chống xóa nhầm) */}
      {deleteOrderModal.isOpen && deleteOrderModal.order && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-card shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-rose-500/10">
              <div className="flex items-center gap-2">
                <Trash2 className="size-4 text-rose-400" />
                <h2 className="text-sm font-bold text-rose-200">
                  Xác Nhận Xóa Đơn Hàng #{deleteOrderModal.order.code}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDeleteOrderModal((p) => ({ ...p, isOpen: false }))}
                className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary cursor-pointer"
                aria-label="Đóng"
              >
                <X className="size-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmDeleteOrder} className="p-5 space-y-4 text-xs">
              {deleteOrderModal.error && (
                <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 font-medium flex items-center gap-2">
                  <AlertCircle className="size-4 shrink-0" />
                  <span>{deleteOrderModal.error}</span>
                </div>
              )}

              <div className="p-3.5 rounded-xl border border-border bg-background/60 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Mã đơn:</span>
                  <strong className="font-mono text-foreground">#{deleteOrderModal.order.code}</strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Khách hàng:</span>
                  <span className="font-medium text-foreground truncate max-w-[230px]">
                    {deleteOrderModal.order.email}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Thời gian:</span>
                  <span className="font-mono text-foreground">
                    {new Date(deleteOrderModal.order.createdAt).toLocaleString("vi-VN")}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/50">
                  <span className="text-muted-foreground">Số tiền đơn:</span>
                  <strong className="text-sm font-bold text-rose-400 tabular-nums">
                    {formatPrice(deleteOrderModal.order.totalCents)}
                  </strong>
                </div>
              </div>

              {(deleteOrderModal.order.status === "paid" || deleteOrderModal.order.status === "processing") && (
                <div className="p-3 rounded-xl border border-amber-500/35 bg-amber-500/10 text-amber-200 flex items-start gap-2">
                  <AlertCircle className="size-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    Đơn này đang ở trạng thái <strong>Đã thanh toán</strong>. Sau khi xóa, số tiền{" "}
                    <strong>{formatPrice(deleteOrderModal.order.totalCents)}</strong> sẽ được trừ khỏi doanh thu ngày{" "}
                    <strong>{formatDateKeyVi(getLocalDateKey(deleteOrderModal.order.createdAt))}</strong> và tổng doanh thu.
                  </span>
                </div>
              )}

              {deleteOrderModal.order.items.some(
                (it) =>
                  ((it.serials && it.serials.length > 0) || Boolean(it.serial)) &&
                  !it.name.startsWith("Đơn Bán Ngoài Thủ Công")
              ) && (
                <label className="flex items-start gap-2 p-3 rounded-xl border border-border bg-secondary/20 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deleteOrderModal.restoreSerials}
                    onChange={(e) =>
                      setDeleteOrderModal((p) => ({ ...p, restoreSerials: e.target.checked }))
                    }
                    className="size-4 mt-0.5 rounded text-primary focus:ring-primary cursor-pointer"
                  />
                  <span className="text-muted-foreground">
                    <strong className="text-foreground block">Hoàn lại serial về Kho Serials để bán tiếp</strong>
                    Chỉ bật nếu đây là đơn bấm nhầm và khách chưa nhận tài khoản/key.
                  </span>
                </label>
              )}

              <p className="text-[11px] text-muted-foreground">
                Thao tác này sẽ xóa vĩnh viễn đơn hàng và không thể hoàn tác. Bạn chắc chắn muốn xóa?
              </p>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={deleteOrderModal.isSubmitting}
                  onClick={() => setDeleteOrderModal((p) => ({ ...p, isOpen: false }))}
                  className="text-xs cursor-pointer"
                >
                  Giữ lại (Không xóa)
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  variant="destructive"
                  disabled={deleteOrderModal.isSubmitting}
                  className="text-xs font-bold cursor-pointer"
                >
                  {deleteOrderModal.isSubmitting ? "Đang xóa..." : "Xác nhận xóa vĩnh viễn"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Xác nhận xóa phiếu nhập hàng (Chi) */}
      {confirmDeleteImport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-card shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-rose-500/10">
              <div className="flex items-center gap-2">
                <Trash2 className="size-4 text-rose-400" />
                <h2 className="text-sm font-bold text-rose-200">Xác Nhận Xóa Phiếu Chi Nhập Hàng</h2>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDeleteImport(null)}
                className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary cursor-pointer"
                aria-label="Đóng"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3.5 rounded-xl border border-border bg-background/60 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Hàng nhập:</span>
                  <strong className="text-foreground text-right">{confirmDeleteImport.itemInfo}</strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Ngày nhập:</span>
                  <span className="font-mono text-foreground">{formatDateKeyVi(confirmDeleteImport.importDate)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/50">
                  <span className="text-muted-foreground">Chi phí đã trừ:</span>
                  <strong className="text-sm font-bold text-amber-300 tabular-nums">
                    -{formatPrice(confirmDeleteImport.totalCents)}
                  </strong>
                </div>
              </div>

              <p className="text-[11px] text-muted-foreground">
                Khi xóa phiếu nhập này, doanh thu ròng ngày{" "}
                <strong className="text-foreground">{formatDateKeyVi(confirmDeleteImport.importDate)}</strong> sẽ được cộng hoàn lại{" "}
                <strong className="text-emerald-400">+{formatPrice(confirmDeleteImport.totalCents)}</strong>.
              </p>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={Boolean(deletingImportId)}
                  onClick={() => setConfirmDeleteImport(null)}
                  className="text-xs cursor-pointer"
                >
                  Giữ lại
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={Boolean(deletingImportId)}
                  onClick={handleConfirmDeleteStockImport}
                  className="text-xs font-bold cursor-pointer"
                >
                  {deletingImportId ? "Đang xóa..." : "Xác nhận xóa phiếu nhập"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
