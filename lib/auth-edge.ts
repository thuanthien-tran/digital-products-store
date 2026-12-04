import { SignJWT, jwtVerify } from "jose"

function getJwtSecret(): Uint8Array {
  const secretStr = process.env.JWT_SECRET
  if (!secretStr) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("FATAL: JWT_SECRET environment variable must be set in production.")
    }
    return new TextEncoder().encode("dev_insecure_fallback_secret_only_for_local_development")
  }
  return new TextEncoder().encode(secretStr)
}

export async function createAdminToken(
  username: string,
  tokenVersion = 1,
  jti?: string
): Promise<string> {
  const sessionId =
    jti ||
    (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `adm_${Date.now()}`)
  return new SignJWT({ username, role: "admin", tv: tokenVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setJti(sessionId)
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(getJwtSecret())
}

export const signAdminToken = createAdminToken

export async function verifyAdminToken(
  token: string
): Promise<{ username: string; tv: number; jti?: string } | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret())
    if (payload.role !== "admin" || typeof payload.username !== "string") {
      return null
    }
    const tv = typeof payload.tv === "number" ? payload.tv : 1
    const jti = typeof payload.jti === "string" ? payload.jti : undefined
    return { username: payload.username, tv, jti }
  } catch {
    return null
  }
}

export async function createCtvToken(tokenVersion = 1): Promise<string> {
  return new SignJWT({ role: "ctv", tv: tokenVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(getJwtSecret())
}

export async function verifyCtvToken(
  token: string
): Promise<{ valid: boolean; role?: string; tv: number }> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret())
    const isOk = payload.role === "ctv" || payload.role === "admin"
    const tv = typeof payload.tv === "number" ? payload.tv : 1
    return { valid: isOk, role: typeof payload.role === "string" ? payload.role : undefined, tv }
  } catch {
    return { valid: false, tv: 0 }
  }
}
