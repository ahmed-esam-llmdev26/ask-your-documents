// Session scoping for the public demo. Each visitor gets an opaque session id
// in a cookie; their documents live under that id, and every search also
// covers the shared "public" library of sample documents. Nobody can read
// another visitor's uploads.
import { randomUUID } from "node:crypto"

export const PUBLIC_SESSION = "public"
export const SESSION_COOKIE = "ayd_session"
export const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 30

export function newSessionId(): string {
  return `s_${randomUUID().replace(/-/g, "")}`
}

export function isSessionId(value: string | undefined | null): value is string {
  return typeof value === "string" && /^s_[0-9a-f]{32}$/.test(value)
}

// What a request is allowed to read: its own session plus the samples.
export function scopesFor(session: string): string[] {
  return session === PUBLIC_SESSION ? [PUBLIC_SESSION] : [session, PUBLIC_SESSION]
}
