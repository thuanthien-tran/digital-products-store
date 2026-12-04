import crypto from "node:crypto"

const COMMON_EMAIL_DOMAIN_TYPOS: Record<string, string> = {
  "gmai.com": "gmail.com",
  "gmial.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gnail.com": "gmail.com",
  "gmaill.com": "gmail.com",
  "gmail.con": "gmail.com",
  "gmail.cm": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.vn": "gmail.com",
  "hotmai.com": "hotmail.com",
  "hotmail.con": "hotmail.com",
  "outlok.com": "outlook.com",
  "yaho.com": "yahoo.com",
  "yahoo.con": "yahoo.com",
}

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "tempmail.com",
  "temp-mail.org",
  "10minutemail.com",
  "10minutemail.net",
  "guerrillamail.com",
  "guerrillamail.net",
  "sharklasers.com",
  "mailinator.com",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
  "trashmail.com",
  "getnada.com",
  "mohmal.com",
  "dispostable.com",
  "maildrop.cc",
  "throwawaymail.com",
  "fakeinbox.com",
  "minuteinbox.com",
  "emailondeck.com",
  "tmpmail.org",
  "tmpmail.net",
  "tempail.com",
  "moakt.com",
  "mail.tm",
  "internxt.com",
])

/**
 * Validates email format according to RFC 5322 standard
 */
export function validateEmail(
  email: unknown,
  options?: { blockDisposable?: boolean; checkTypos?: boolean }
): { valid: boolean; normalized?: string; error?: string } {
  if (typeof email !== "string") {
    return { valid: false, error: "Email phải là chuỗi ký tự" }
  }

  const trimmed = email.trim().toLowerCase()
  if (!trimmed) {
    return { valid: false, error: "Email không được để trống" }
  }

  if (/\s/.test(trimmed)) {
    return { valid: false, error: "Email không được chứa khoảng trắng" }
  }

  if (trimmed.length > 254) {
    return { valid: false, error: "Email quá dài (tối đa 254 ký tự)" }
  }

  const emailRegex = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/
  if (!emailRegex.test(trimmed)) {
    return { valid: false, error: "Định dạng email không hợp lệ (Ví dụ: ban@gmail.com)" }
  }

  const [localPart, domain] = trimmed.split("@")
  if (!localPart || !domain || localPart.startsWith(".") || localPart.endsWith(".") || localPart.includes("..")) {
    return { valid: false, error: "Định dạng tên email không hợp lệ (không được có dấu chấm đầu/cuối hoặc liền nhau)" }
  }

  const tld = domain.split(".").pop() || ""
  if (tld.length < 2 || !/^[a-z]+$/.test(tld)) {
    return { valid: false, error: `Đuôi tên miền ".${tld}" không hợp lệ` }
  }

  if (options?.checkTypos !== false && COMMON_EMAIL_DOMAIN_TYPOS[domain]) {
    return {
      valid: false,
      error: `Tên miền "${domain}" có vẻ bị gõ nhầm. Ý bạn là "${localPart}@${COMMON_EMAIL_DOMAIN_TYPOS[domain]}"?`,
    }
  }

  if (options?.blockDisposable && DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
    return {
      valid: false,
      error: `Không hỗ trợ email tạm thời/mail rác (${domain}). Vui lòng dùng Gmail chính chủ.`,
    }
  }

  return { valid: true, normalized: trimmed }
}

/**
 * Validates purchase quantity strictly
 */
export function validateQuantity(
  qty: unknown,
  maxAllowed = 50,
  currentStock?: number
): { valid: boolean; value: number; error?: string } {
  if (qty === undefined || qty === null || qty === "") {
    return { valid: false, value: 0, error: "Số lượng không được để trống" }
  }

  const num = Number(qty)
  if (!Number.isInteger(num)) {
    return { valid: false, value: 0, error: "Số lượng phải là số nguyên" }
  }

  if (num <= 0) {
    return { valid: false, value: 0, error: "Số lượng mua tối thiểu là 1" }
  }

  if (num > maxAllowed) {
    return { valid: false, value: 0, error: `Số lượng mua tối đa là ${maxAllowed}` }
  }

  if (currentStock !== undefined && num > currentStock) {
    return {
      valid: false,
      value: num,
      error: `Kho không đủ hàng (Hiện chỉ còn ${currentStock} sản phẩm)`,
    }
  }

  return { valid: true, value: num }
}

/**
 * Generates an unguessable 32-character hexadecimal token for order access
 */
export function generateAccessToken(): string {
  return crypto.randomBytes(24).toString("hex")
}
