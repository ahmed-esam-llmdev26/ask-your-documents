// In-process indexing queue: uploads return immediately with a job id, a
// single serial worker runs the pipeline (parse, chunk, embed, index) outside
// the request path. One worker by design: embedding is CPU work and a small
// demo should not run two ingests at once. Swap for a real queue (BullMQ,
// pg-boss) behind the same enqueue/getJob surface when deploying multi-node.
import { randomUUID } from "node:crypto"
import { ingest } from "./pipeline.ts"

export interface Job {
  id: string
  session: string
  fileName: string
  status: "queued" | "running" | "done" | "failed"
  result?: { chunks: number; pages: number; parser: string }
  error?: string
  createdAt: string
}

interface Queued extends Job { data?: Uint8Array }

const MAX_PENDING_PER_SESSION = 3
const jobs = new Map<string, Queued>()
const pending: string[] = []
let working = false

function publicJob(job: Queued): Job {
  const { data: _data, ...pub } = job
  return pub
}

async function worker() {
  if (working) return
  working = true
  while (pending.length > 0) {
    const id = pending.shift()!
    const job = jobs.get(id)
    if (!job || job.status !== "queued") continue
    job.status = "running"
    try {
      if (!job.data) throw new Error("upload data was lost before indexing")
      job.result = await ingest(job.session, job.fileName, job.data)
      job.status = "done"
    } catch (e) {
      job.status = "failed"
      job.error = e instanceof Error ? e.message : "indexing failed"
    }
    delete job.data
  }
  working = false
}

export function enqueue(session: string, fileName: string, data: Uint8Array): Job {
  const waiting = pending.filter((id) => jobs.get(id)?.session === session).length
  if (waiting >= MAX_PENDING_PER_SESSION) throw new Error("Too many files are still indexing. Wait for them to finish.")
  const job: Queued = {
    id: `job_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
    session,
    fileName,
    status: "queued",
    createdAt: new Date().toISOString(),
    data,
  }
  jobs.set(job.id, job)
  pending.push(job.id)
  void worker()
  return publicJob(job)
}

// A job is only readable by the session that created it: ids are random, but
// the ownership check is what actually enforces it.
export function getJob(id: string, session: string): Job | undefined {
  const job = jobs.get(id)
  if (!job || job.session !== session) return undefined
  return publicJob(job)
}

export function queueStats() {
  let queued = 0
  let running = 0
  for (const job of jobs.values()) {
    if (job.status === "queued") queued += 1
    if (job.status === "running") running += 1
  }
  return { queued, running }
}
