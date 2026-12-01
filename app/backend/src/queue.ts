// In-process indexing queue: uploads return immediately with a job id, a
// single serial worker runs the pipeline (parse, chunk, embed, index) outside
// the request path. One worker by design: embedding is CPU work and a laptop
// demo should not run two ingests at once. Swap for a real queue (BullMQ,
// pg-boss) behind the same enqueue/getJob surface when deploying multi-node.
import { ingest } from "./pipeline.ts"

export interface Job {
  id: string
  fileName: string
  status: "queued" | "running" | "done" | "failed"
  result?: { chunks: number; pages: number; parser: string }
  error?: string
}

const jobs = new Map<string, Job>()
const pending: string[] = []
let working = false
let nextId = 1

async function worker() {
  if (working) return
  working = true
  while (pending.length > 0) {
    const id = pending.shift()!
    const job = jobs.get(id)!
    job.status = "running"
    try {
      job.result = await ingest(job.fileName, job.data)
      job.status = "done"
    } catch (e) {
      job.status = "failed"
      job.error = e instanceof Error ? e.message : "ingest failed"
    }
    delete job.data
  }
  working = false
}

export function enqueue(fileName: string, data: Uint8Array): Job {
  const job: Job & { data?: Uint8Array } = { id: `job-${nextId++}`, fileName, status: "queued", data }
  jobs.set(job.id, job)
  pending.push(job.id)
  void worker()
  const { data: _d, ...pub } = job
  return pub
}

export function getJob(id: string): Job | undefined {
  const job = jobs.get(id)
  if (!job) return undefined
  const { data: _d, ...pub } = job as Job & { data?: Uint8Array }
  return pub
}
