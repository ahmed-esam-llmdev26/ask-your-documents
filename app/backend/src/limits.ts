// Everything that protects a public deployment, in one module:
// - upload validation: extension allowlist plus a hard size cap, enforced
//   server-side (the client checks too, but the server is the authority)
// - per-visitor rate limiting: a fixed window per client key, per route
// - a global daily budget per action, persisted to disk so a restart cannot
//   reset it, which is what keeps a public demo from draining hosted API keys
// - optional bearer auth: active only when RAG_API_KEY is set, so the keyless
//   demo stays open and a deploy can lock the endpoints without code changes
// - scanning hook: a single seam where a malware/content scanner plugs in
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { UnsupportedError } from "./types.ts"

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
export const MAX_QUESTION_CHARS = 600
export const MAX_DOCS_PER_SESSION = 5

const ALLOWED = /\.(pdf|md|markdown|txt|html|htm|csv|tsv|json|docx)$/i

export function validateUpload(fileName: string, size: number) {
  if (!ALLOWED.test(fileName)) {
    throw new UnsupportedError(`${fileName}: only PDF, DOCX, Markdown, text, HTML, CSV and JSON are accepted.`)
  }
  if (size > MAX_UPLOAD_BYTES) throw new UnsupportedError(`${fileName}: over the ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB upload limit.`)
  if (size === 0) throw new UnsupportedError(`${fileName}: the file is empty.`)
}

// Scanning hook: default is a no-op. Point this at a scanner (ClamAV, a cloud
// scanning API) when deploying; throw from here to reject a file.
export async function scanUpload(_fileName: string, _data: Uint8Array): Promise<void> {}

export function validateQuestion(question: string): string {
  const q = question.replace(/\s+/g, " ").trim()
  if (!q) throw new UnsupportedError("Ask a question about your documents.")
  if (q.length > MAX_QUESTION_CHARS) throw new UnsupportedError(`Questions are limited to ${MAX_QUESTION_CHARS} characters.`)
  return q
}

// --- per-visitor fixed window ------------------------------------------------

interface Window { count: number; resetAt: number }
const windows = new Map<string, Window>()

export interface LimitResult {
  ok: boolean
  limit: number
  remaining: number
  retryAfterSec: number
  resetAt: number
}

export function rateLimit(key: string, limit: number, windowMs = 60_000, now = Date.now()): LimitResult {
  // Drop expired windows so a busy day cannot grow the map without bound.
  if (windows.size > 5000) {
    for (const [k, w] of windows) if (now > w.resetAt) windows.delete(k)
  }
  const cur = windows.get(key)
  if (!cur || now > cur.resetAt) {
    const fresh = { count: 1, resetAt: now + windowMs }
    windows.set(key, fresh)
    return { ok: true, limit, remaining: limit - 1, retryAfterSec: 0, resetAt: fresh.resetAt }
  }
  if (cur.count >= limit) {
    return { ok: false, limit, remaining: 0, retryAfterSec: Math.max(1, Math.ceil((cur.resetAt - now) / 1000)), resetAt: cur.resetAt }
  }
  cur.count += 1
  return { ok: true, limit, remaining: limit - cur.count, retryAfterSec: 0, resetAt: cur.resetAt }
}

export function resetRateLimits() {
  windows.clear()
}

// --- global daily budget, persisted -----------------------------------------

interface BudgetFile { day: string; counts: Record<string, number> }

export class DailyBudget {
  private file: string
  private state: BudgetFile

  constructor(file: string, now = new Date()) {
    this.file = file
    this.state = this.read(now)
  }

  private dayKey(now: Date) {
    // UTC day: the server's own clock, not a visitor's, so the reset is a
    // single moment for everyone.
    return now.toISOString().slice(0, 10)
  }

  private read(now: Date): BudgetFile {
    try {
      const parsed = JSON.parse(readFileSync(this.file, "utf8")) as BudgetFile
      if (parsed.day === this.dayKey(now) && parsed.counts) return parsed
    } catch {
      // no file yet, or an unreadable one: start the day clean
    }
    return { day: this.dayKey(now), counts: {} }
  }

  private persist() {
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      const tmp = `${this.file}.tmp`
      writeFileSync(tmp, JSON.stringify(this.state))
      renameSync(tmp, this.file)
    } catch {
      // A read-only data directory must not break the app: the in-memory
      // counter still applies for the life of the process.
    }
  }

  used(name: string, now = new Date()): number {
    if (this.state.day !== this.dayKey(now)) this.state = { day: this.dayKey(now), counts: {} }
    return this.state.counts[name] ?? 0
  }

  // Returns ok=false once the day's budget for `name` is spent.
  take(name: string, cap: number, now = new Date()): { ok: boolean; used: number; cap: number } {
    const used = this.used(name, now)
    if (used >= cap) return { ok: false, used, cap }
    this.state.counts[name] = used + 1
    this.persist()
    return { ok: true, used: used + 1, cap }
  }

  // Give a slot back when the work never happened (a failed upload, a
  // rejected request), so a visitor's error does not eat the day's budget.
  refund(name: string, now = new Date()) {
    const used = this.used(name, now)
    if (used > 0) {
      this.state.counts[name] = used - 1
      this.persist()
    }
  }
}

let budget: DailyBudget | null = null
export function getDailyBudget(env: NodeJS.ProcessEnv = process.env): DailyBudget {
  if (!budget) budget = new DailyBudget(env.RAG_LIMITS_FILE ?? "backend/.data/limits.json")
  return budget
}

export function limitsReport(env: NodeJS.ProcessEnv = process.env) {
  return {
    chatPerMinute: numberFromEnv(env.RATE_LIMIT_CHAT_PER_MIN, 12),
    uploadsPerMinute: numberFromEnv(env.RATE_LIMIT_UPLOAD_PER_MIN, 6),
    chatsPerDay: numberFromEnv(env.DAILY_CHAT_CAP, 300),
    uploadsPerDay: numberFromEnv(env.DAILY_UPLOAD_CAP, 40),
    maxUploadMB: Math.round(MAX_UPLOAD_BYTES / 1024 / 1024),
    maxDocsPerSession: MAX_DOCS_PER_SESSION,
    maxQuestionChars: MAX_QUESTION_CHARS,
  }
}

function numberFromEnv(raw: string | undefined, fallback: number) {
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback
}

export function authorized(req: Request): boolean {
  const expected = process.env.RAG_API_KEY
  if (!expected) return true
  return req.headers.get("authorization") === `Bearer ${expected}`
}

// First hop of X-Forwarded-For is the visitor when the app sits behind one
// proxy that overwrites the header (Vercel, Fly, nginx with proxy_set_header).
// Behind no proxy this is just a constant, which is why the daily budget is
// the backstop that does not depend on the visitor being identifiable.
export function clientKey(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
  const real = req.headers.get("x-real-ip")?.trim()
  const cf = req.headers.get("cf-connecting-ip")?.trim()
  return fwd || real || cf || "anon"
}
