import { NextResponse } from "next/server"
import { getJob } from "@backend/queue.ts"

// GET /api/jobs?id=job-1 -> indexing job status for the upload adapter to poll.
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? ""
  const job = getJob(id)
  if (!job) return NextResponse.json({ error: "unknown job" }, { status: 404 })
  return NextResponse.json(job)
}
