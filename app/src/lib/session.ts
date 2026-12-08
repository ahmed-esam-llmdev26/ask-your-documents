import type { NextRequest } from "next/server"
import { SESSION_COOKIE, SESSION_MAX_AGE_SEC, isSessionId, newSessionId } from "@backend/sessions.ts"

// The visitor's document namespace, carried in an http-only cookie. A request
// without one gets a fresh id and the response sets it, so the upload and the
// question that follows land in the same namespace.
export interface SessionInfo {
  session: string
  issued: boolean
}

export function readSession(req: NextRequest): SessionInfo {
  const raw = req.cookies.get(SESSION_COOKIE)?.value
  if (isSessionId(raw)) return { session: raw, issued: false }
  return { session: newSessionId(), issued: true }
}

export function sessionCookieHeader(session: string): string {
  const parts = [
    `${SESSION_COOKIE}=${session}`,
    "Path=/",
    `Max-Age=${SESSION_MAX_AGE_SEC}`,
    "HttpOnly",
    "SameSite=Lax",
  ]
  if (process.env.NODE_ENV === "production") parts.push("Secure")
  return parts.join("; ")
}

export function withSession<T extends Response>(res: T, info: SessionInfo): T {
  if (info.issued) res.headers.append("set-cookie", sessionCookieHeader(info.session))
  return res
}
