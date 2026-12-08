import { NextResponse, type NextRequest } from "next/server"
import { getJob } from "@backend/queue.ts"
import { authorized } from "@backend/limits.ts"
import { readSession, withSession } from "@/lib/session"

// GET /api/jobs?id=job_... -> indexing job status for the upload adapter to
// poll. Jobs are readable only by the session that created them.
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  const info = readSession(req)
  const id = new URL(req.url).searchParams.get("id") ?? ""
  const job = getJob(id, info.session)
  if (!job) return withSession(NextResponse.json({ error: "unknown job" }, { status: 404 }), info)
  return withSession(NextResponse.json(job, { headers: { "cache-control": "no-store" } }), info)
}
