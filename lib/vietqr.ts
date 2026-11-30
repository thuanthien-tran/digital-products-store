/**
 * Generate VietQR payment URL for bank transfer
 * Compatible with VietQR standard (Napas247)
 * - Uses official img.vietqr.io (BIN 963388) for Timo by BVBank
 * - Keeps SePay VietQR renderer for MBBank / other banks
 */

export function isTimoBankCode(bankCode: string): boolean {
  const norm = (bankCode || '').trim().toUpperCase()
  return norm === 'TIMO' || norm === '963388' || norm === 'VCCB' || norm.includes('TIMO')
}

export function generateVietQRUrl({
  bankCode,
  accountNumber,
  accountName,
  amount,
  description,
  template = 'qr_only',
}: {
  bankCode: string
  accountNumber: string
  accountName?: string
  amount: number
  description: string
  template?: string
}): string {
  const encodedDescription = encodeURIComponent(description)
  const cleanAccount = (accountNumber || '').trim()

  if (isTimoBankCode(bankCode)) {
    const cleanName = (accountName || '').trim()
    const nameParam = cleanName ? `&accountName=${encodeURIComponent(cleanName)}` : ''
    return `https://img.vietqr.io/image/963388-${encodeURIComponent(cleanAccount)}-${template}.png?amount=${amount}&addInfo=${encodedDescription}${nameParam}`
  }

  return `https://qr.sepay.vn/img?bank=${encodeURIComponent(bankCode)}&acc=${encodeURIComponent(cleanAccount)}&template=${template}&amount=${amount}&des=${encodedDescription}`
}

/**
 * Generate VietQR deeplink for banking app
 */
export function generateVietQRDeeplink({
  bankCode,
  accountNumber,
  accountName,
  amount,
  description,
}: {
  bankCode: string
  accountNumber: string
  accountName?: string
  amount: number
  description: string
}): string {
  return generateVietQRUrl({
    bankCode,
    accountNumber,
    accountName,
    amount,
    description,
    template: 'compact',
  })
}

// Map of common Vietnamese bank codes
export const BANK_CODES: Record<string, string> = {
  TIMO: 'TIMO',
  MB: 'MB',
  VCB: 'VCB',
  TCB: 'TCB',
  ACB: 'ACB',
  BIDV: 'BIDV',
  VPB: 'VPB',
  TPB: 'TPB',
  MSB: 'MSB',
  OCB: 'OCB',
  SHB: 'SHB',
  STB: 'STB',
  HDB: 'HDB',
  VIB: 'VIB',
}
