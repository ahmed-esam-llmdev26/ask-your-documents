// Hardening-lite, all in one small module:
// - upload validation: extension allowlist and a hard size cap, enforced
//   server-side (the client checks too, but the server is the authority)
// - rate limiting: a fixed-window in-memory counter per client key
// - optional bearer auth: active only when RAG_API_KEY is set, so the keyless
//   demo stays open and a deploy can lock the endpoints without code changes
// - scanning hook: a single seam where a malware/content scanner plugs in
import { UnsupportedError } from "./types.ts"

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
const ALLOWED = /\.(pdf|md|txt)$/i

export function validateUpload(fileName: string, size: number) {
  if (!ALLOWED.test(fileName)) throw new UnsupportedError(`${fileName}: only .pdf, .md and .txt are accepted.`)
  if (size > MAX_UPLOAD_BYTES) throw new UnsupportedError(`${fileName}: over the 10 MB upload limit.`)
}

// Scanning hook: default is a no-op. Point this at a scanner (ClamAV, a cloud
// scanning API) when deploying; throw from here to reject a file.
export async function scanUpload(_fileName: string, _data: Uint8Array): Promise<void> {}

const windows = new Map<string, { count: number; resetAt: number }>()

export function rateLimit(key: string, limit = 30, windowMs = 60_000): boolean {
  const now = Date.now()
  const cur = windows.get(key)
  if (!cur || now > cur.resetAt) {
    windows.set(key, { count: 1, resetAt: now + windowMs })
    return true
  }
  if (cur.count >= limit) return false
  cur.count += 1
  return true
}

export function authorized(req: Request): boolean {
  const expected = process.env.RAG_API_KEY
  if (!expected) return true
  return req.headers.get("authorization") === `Bearer ${expected}`
}

export function clientKey(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local"
}
