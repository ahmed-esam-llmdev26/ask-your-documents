import { NextResponse } from "next/server"
import { adapterReport, getAdapters } from "@backend/pipeline.ts"
import { enqueue } from "@backend/queue.ts"
import { authorized, clientKey, rateLimit, scanUpload, validateUpload } from "@backend/guard.ts"
import { UnsupportedError } from "@backend/types.ts"

export const maxDuration = 60

// GET: list indexed documents (+ which adapters are running).
export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  const docs = await getAdapters().store.list()
  return NextResponse.json({ documents: docs, adapters: adapterReport() })
}

// POST: upload one file (multipart form, field "file"). Validation and a
// scanning hook run inline; indexing is queued and runs in the worker.
// Returns 202 with a job id; poll GET /api/jobs?id= for the outcome.
export async function POST(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  if (!rateLimit(clientKey(req))) return NextResponse.json({ error: "rate limit exceeded" }, { status: 429 })
  try {
    const form = await req.formData()
    const file = form.get("file")
    if (!(file instanceof File)) return NextResponse.json({ error: "missing file" }, { status: 400 })
    const data = new Uint8Array(await file.arrayBuffer())
    validateUpload(file.name, data.byteLength)
    await scanUpload(file.name, data)
    const job = enqueue(file.name, data)
    return NextResponse.json({ jobId: job.id, status: job.status }, { status: 202 })
  } catch (e) {
    if (e instanceof UnsupportedError) return NextResponse.json({ error: e.message, unsupported: true }, { status: 422 })
    const message = e instanceof Error ? e.message : "upload failed"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
