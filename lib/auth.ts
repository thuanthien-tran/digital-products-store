import { SignJWT, jwtVerify } from 'jose'

function getJwtSecret(): Uint8Array {
  const secretStr = process.env.JWT_SECRET
  if (!secretStr) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FATAL: JWT_SECRET environment variable must be set in production.')
    }
    return new TextEncoder().encode('dev_insecure_fallback_secret_only_for_local_development')
  }
  return new TextEncoder().encode(secretStr)
}

export async function createAdminToken(username: string, tokenVersion = 1): Promise<string> {
  return new SignJWT({ username, role: 'admin', tv: tokenVersion })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('24h')
    .sign(getJwtSecret())
}

export const signAdminToken = createAdminToken

export async function verifyAdminToken(token: string): Promise<{ username: string; tv: number } | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret())
    if (payload.role !== 'admin' || typeof payload.username !== 'string') {
      return null
    }
    const tv = typeof payload.tv === 'number' ? payload.tv : 1
    return { username: payload.username, tv }
  } catch {
    return null
  }
}

/**
 * Universal admin request verifier.
 * Checks HTTP Authorization Header (Bearer token) or HttpOnly cookie 'admin_token'
 * and enforces server-side tokenVersion revocation.
 */
export async function verifyAdminRequest(req: Request): Promise<{ authenticated: boolean; username?: string }> {
  let verified: { username: string; tv: number } | null = null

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
  } catch {
    // Non-fatal in edge/non-DB contexts
  }

  return { authenticated: true, username: verified.username }
}

export async function createCtvToken(tokenVersion = 1): Promise<string> {
  return new SignJWT({ role: 'ctv', tv: tokenVersion })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('30d')
    .sign(getJwtSecret())
}

export async function verifyCtvToken(token: string): Promise<{ valid: boolean; role?: string; tv: number }> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret())
    const isOk = payload.role === 'ctv' || payload.role === 'admin'
    const tv = typeof payload.tv === 'number' ? payload.tv : 1
    return { valid: isOk, role: typeof payload.role === 'string' ? payload.role : undefined, tv }
  } catch {
    return { valid: false, tv: 0 }
  }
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
