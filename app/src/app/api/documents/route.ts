import { NextResponse, type NextRequest } from "next/server"
import { adapterReport, ensureSamples, getAdapters, listDocs, removeDoc } from "@backend/pipeline.ts"
import {
  MAX_DOCS_PER_SESSION,
  authorized,
  clientKey,
  getDailyBudget,
  limitsReport,
  rateLimit,
  scanUpload,
  validateUpload,
} from "@backend/limits.ts"
import { PUBLIC_SESSION } from "@backend/sessions.ts"
import { enqueue } from "@backend/queue.ts"
import { UnsupportedError } from "@backend/types.ts"
import { readSession, withSession } from "@/lib/session"

export const maxDuration = 60

// GET: the documents this visitor can search (their own plus the samples),
// the adapters that are running, and the limits the demo enforces.
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  const info = readSession(req)
  await ensureSamples()
  const documents = await listDocs(info.session)
  return withSession(
    NextResponse.json({
      documents,
      adapters: adapterReport(),
      limits: limitsReport(),
      samples: documents.filter((d) => d.session === PUBLIC_SESSION).map((d) => d.name),
    }),
    info,
  )
}

// POST: upload one file (multipart form, field "file"). Validation and the
// scanning hook run inline; indexing is queued and runs in the worker.
// Returns 202 with a job id; poll GET /api/jobs?id= for the outcome.
export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  const info = readSession(req)
  const limits = limitsReport()
  const perVisitor = rateLimit(`upload:${clientKey(req)}`, limits.uploadsPerMinute)
  if (!perVisitor.ok) {
    return withSession(
      NextResponse.json(
        { error: `Too many uploads at once. Try again in ${perVisitor.retryAfterSec}s.` },
        { status: 429, headers: { "retry-after": String(perVisitor.retryAfterSec) } },
      ),
      info,
    )
  }

  let file: File | null = null
  let data: Uint8Array
  try {
    const form = await req.formData()
    const candidate = form.get("file")
    if (!(candidate instanceof File)) return withSession(NextResponse.json({ error: "Attach a file in the \"file\" field." }, { status: 400 }), info)
    file = candidate
    data = new Uint8Array(await file.arrayBuffer())
    validateUpload(file.name, data.byteLength)
    await scanUpload(file.name, data)
  } catch (e) {
    if (e instanceof UnsupportedError) return withSession(NextResponse.json({ error: e.message, unsupported: true }, { status: 422 }), info)
    return withSession(NextResponse.json({ error: e instanceof Error ? e.message : "upload failed" }, { status: 400 }), info)
  }

  const own = (await getAdapters().store.list([info.session])).length
  if (own >= MAX_DOCS_PER_SESSION) {
    return withSession(
      NextResponse.json(
        { error: `This demo keeps ${MAX_DOCS_PER_SESSION} documents per visitor. Delete one from the list first.` },
        { status: 409 },
      ),
      info,
    )
  }

  const budget = getDailyBudget().take("upload", limits.uploadsPerDay)
  if (!budget.ok) {
    return withSession(
      NextResponse.json({ error: "The public demo has taken its uploads for today. It resets at midnight UTC.", dailyCapReached: true }, { status: 429 }),
      info,
    )
  }

  try {
    const job = enqueue(info.session, file.name, data)
    return withSession(NextResponse.json({ jobId: job.id, status: job.status }, { status: 202 }), info)
  } catch (e) {
    getDailyBudget().refund("upload")
    return withSession(NextResponse.json({ error: e instanceof Error ? e.message : "could not queue the file" }, { status: 429 }), info)
  }
}

// DELETE /api/documents?name=file.pdf -> drop a visitor's own document. The
// shared samples are read-only.
export async function DELETE(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  const info = readSession(req)
  const name = new URL(req.url).searchParams.get("name") ?? ""
  if (!name) return withSession(NextResponse.json({ error: "name is required" }, { status: 400 }), info)
  const removed = await removeDoc(info.session, name)
  if (!removed) return withSession(NextResponse.json({ error: "No such document in your session." }, { status: 404 }), info)
  return withSession(NextResponse.json({ removed: true, name }), info)
}
