import {
  createAdminToken,
  signAdminToken,
  verifyAdminToken,
  createCtvToken,
  verifyCtvToken,
} from './auth-edge'

export { createAdminToken, signAdminToken, verifyAdminToken, createCtvToken, verifyCtvToken }

/**
 * Universal admin request verifier.
 * Checks HTTP Authorization Header (Bearer token) or HttpOnly cookie 'admin_token'
 * and enforces server-side tokenVersion & per-session (jti) revocation.
 */
export async function verifyAdminRequest(req: Request): Promise<{ authenticated: boolean; username?: string; jti?: string }> {
  let verified: { username: string; tv: number; jti?: string } | null = null

  // 1. Check Authorization Header: Bearer <token>
  const authHeader = req.headers.get('authorization')
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim()
    verified = await verifyAdminToken(token)
  }

  // 2. Check Cookie Header
  if (!verified) {
    const cookieHeader = req.headers.get('cookie') || ''
    const match = cookieHeader.match(/admin_token=([^;]+)/)
    if (match) {
      const token = decodeURIComponent(match[1])
      verified = await verifyAdminToken(token)
    }
  }

  if (!verified) {
    return { authenticated: false }
  }

  try {
    const { getAuthTokenVersion } = await import('./auth-revocation')
    const currentVersion = await getAuthTokenVersion('admin')
    if (verified.tv < currentVersion) {
      return { authenticated: false }
    }
    if (verified.jti) {
      const { isAdminSessionRevoked } = await import('./control-center/admin-sessions')
      if (await isAdminSessionRevoked(verified.jti)) {
        return { authenticated: false }
      }
    }
  } catch {
    // Non-fatal in edge/non-DB contexts
  }

  return { authenticated: true, username: verified.username, jti: verified.jti }
}

export async function verifyCtvRequest(req: Request): Promise<boolean> {
  // Admin always has access
  const adminAuth = await verifyAdminRequest(req)
  if (adminAuth.authenticated) return true

  let parsed: { valid: boolean; role?: string; tv: number } = { valid: false, tv: 0 }

  // Check Authorization Header
  const authHeader = req.headers.get('authorization')
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim()
    parsed = await verifyCtvToken(token)
  }

  // Check Cookie
  if (!parsed.valid) {
    const cookieHeader = req.headers.get('cookie') || ''
    const match = cookieHeader.match(/ctv_token=([^;]+)/)
    if (match) {
      const token = decodeURIComponent(match[1])
      parsed = await verifyCtvToken(token)
    }
  }

  if (!parsed.valid) return false

  try {
    const { getAuthTokenVersion } = await import('./auth-revocation')
    const currentVersion = await getAuthTokenVersion('ctv')
    if (parsed.tv < currentVersion) return false
  } catch {
    // ignore
  }

  return true
}

// In-memory brute force protection for admin login (with stale eviction)
const loginAttempts = new Map<string, { count: number; resetAt: number }>()

export function checkLoginRateLimit(identifier: string, maxAttempts = 5, windowMs = 15 * 60 * 1000): boolean {
  const now = Date.now()
  if (loginAttempts.size > 1000) {
    for (const [k, v] of loginAttempts.entries()) {
      if (now > v.resetAt) loginAttempts.delete(k)
    }
  }
  const record = loginAttempts.get(identifier)

  if (!record || now > record.resetAt) {
    loginAttempts.set(identifier, { count: 1, resetAt: now + windowMs })
    return true
  }

  if (record.count >= maxAttempts) {
    return false // Rate limited
  }

  record.count += 1
  return true
}
