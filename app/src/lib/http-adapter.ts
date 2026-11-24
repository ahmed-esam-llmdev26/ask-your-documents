import type { UploadAdapter } from "@uploadcn/core"

export type UploadedDoc = { name: string; size: number; chunks: number }

// Real upload adapter: posts the file to /api/documents (202 + job id), then
// polls /api/jobs until the indexing worker finishes. Upload progress is real
// HTTP progress; the last stretch covers the queued indexing job. A 422 means
// the file is unsupported in the current adapter configuration (e.g. a
// scanned PDF with no OCR configured).
async function waitForJob(jobId: string, signal: AbortSignal): Promise<{ chunks: number }> {
  for (;;) {
    if (signal.aborted) throw new DOMException("aborted", "AbortError")
    await new Promise((r) => setTimeout(r, 400))
    const res = await fetch(`/api/jobs?id=${encodeURIComponent(jobId)}`)
    const job = await res.json()
    if (job.status === "done") return { chunks: job.result?.chunks ?? 0 }
    if (job.status === "failed") throw new Error(job.error ?? "indexing failed")
  }
}

export const httpAdapter: UploadAdapter<UploadedDoc> = {
  name: "http-api",
  upload({ file, onProgress, signal }) {
    return new Promise<UploadedDoc>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open("POST", "/api/documents")
      const form = new FormData()
      form.append("file", file, file.name)
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded * 0.9, e.total)
      xhr.onload = () => {
        void (async () => {
          try {
            const body = JSON.parse(xhr.responseText)
            if (xhr.status === 202) {
              const { chunks } = await waitForJob(body.jobId, signal)
              onProgress(file.size, file.size)
              resolve({ name: file.name, size: file.size, chunks })
            } else {
              reject(new Error(body.error ?? `HTTP ${xhr.status}`))
            }
          } catch (e) {
            reject(e instanceof Error ? e : new Error(String(e)))
          }
        })()
      }
      xhr.onerror = () => reject(new Error("network error"))
      signal.addEventListener("abort", () => { xhr.abort(); reject(new DOMException("aborted", "AbortError")) })
      xhr.send(form)
    })
  },
}
