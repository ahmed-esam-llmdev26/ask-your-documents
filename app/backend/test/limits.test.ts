import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  DailyBudget,
  MAX_UPLOAD_BYTES,
  rateLimit,
  resetRateLimits,
  validateQuestion,
  validateUpload,
} from "../src/limits.ts"

test("a visitor gets a fixed number of questions per window, then a wait", () => {
  resetRateLimits()
  const t0 = 1_000_000
  for (let i = 0; i < 3; i++) assert.equal(rateLimit("chat:1.2.3.4", 3, 60_000, t0 + i).ok, true)
  const blocked = rateLimit("chat:1.2.3.4", 3, 60_000, t0 + 10)
  assert.equal(blocked.ok, false)
  assert.equal(blocked.remaining, 0)
  assert.equal(blocked.retryAfterSec, 60)
  // A different visitor keeps their own budget.
  assert.equal(rateLimit("chat:5.6.7.8", 3, 60_000, t0 + 10).ok, true)
  // The window reopens on its own.
  assert.equal(rateLimit("chat:1.2.3.4", 3, 60_000, t0 + 61_000).ok, true)
})

test("the daily budget stops at the cap and survives a restart", () => {
  const dir = mkdtempSync(join(tmpdir(), "rag-limits-"))
  const file = join(dir, "limits.json")
  const day1 = new Date("2026-12-08T10:00:00Z")
  const first = new DailyBudget(file, day1)
  assert.equal(first.take("chat", 2, day1).ok, true)
  assert.equal(first.take("chat", 2, day1).ok, true)
  const third = first.take("chat", 2, day1)
  assert.equal(third.ok, false)
  assert.equal(third.used, 2)

  // A restart on the same day must not hand out a fresh budget.
  const restarted = new DailyBudget(file, day1)
  assert.equal(restarted.take("chat", 2, day1).ok, false)
  assert.equal(JSON.parse(readFileSync(file, "utf8")).counts.chat, 2)

  // A new UTC day starts clean.
  const day2 = new Date("2026-12-09T00:00:05Z")
  assert.equal(restarted.take("chat", 2, day2).ok, true)
})

test("a refunded slot can be used again", () => {
  const dir = mkdtempSync(join(tmpdir(), "rag-limits-"))
  const budget = new DailyBudget(join(dir, "limits.json"), new Date("2026-12-08T10:00:00Z"))
  const now = new Date("2026-12-08T10:00:00Z")
  assert.equal(budget.take("upload", 1, now).ok, true)
  assert.equal(budget.take("upload", 1, now).ok, false)
  budget.refund("upload", now)
  assert.equal(budget.take("upload", 1, now).ok, true)
})

test("uploads are checked for type, size and emptiness", () => {
  assert.doesNotThrow(() => validateUpload("contract.pdf", 1024))
  assert.doesNotThrow(() => validateUpload("notes.DOCX", 1024))
  assert.doesNotThrow(() => validateUpload("table.csv", 1024))
  assert.throws(() => validateUpload("setup.exe", 1024), /only PDF, DOCX/)
  assert.throws(() => validateUpload("big.pdf", MAX_UPLOAD_BYTES + 1), /upload limit/)
  assert.throws(() => validateUpload("empty.txt", 0), /empty/)
})

test("questions are trimmed, capped and never empty", () => {
  assert.equal(validateQuestion("  What is   the notice period? "), "What is the notice period?")
  assert.throws(() => validateQuestion("   "), /Ask a question/)
  assert.throws(() => validateQuestion("x".repeat(601)), /limited to 600/)
})
