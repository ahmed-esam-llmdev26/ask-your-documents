import { readdir, readFile } from "node:fs/promises"
import { extname, join } from "node:path"
import { bestPassage } from "./citations.ts"
import { chunkDocument } from "./chunk.ts"
import { resolveAdapters, type Adapters } from "./config.ts"
import { limitsReport } from "./limits.ts"
import { PUBLIC_SESSION, scopesFor } from "./sessions.ts"
import { resolveFileStore, type FileStore } from "./store/files.ts"
import type { Citation, DocSummary } from "./types.ts"

let adapters: Adapters | null = null
let files: FileStore | null = null
export function getFileStore(): FileStore {
  if (!files) files = resolveFileStore()
  return files
}
export function getAdapters(): Adapters {
  if (!adapters) adapters = resolveAdapters()
  return adapters
}

export function adapterReport() {
  const a = getAdapters()
  return { parser: a.parser.name, embedder: a.embedder.name, store: a.store.name, reranker: a.reranker.name, generator: a.generator.name, files: getFileStore().name }
}

export async function ingest(session: string, fileName: string, data: Uint8Array) {
  const a = getAdapters()
  const parsed = await a.parser.parse(fileName, data)
  const chunks = chunkDocument(parsed)
  if (chunks.length === 0) throw new Error(`${fileName}: no readable text was found in this file.`)
  const embeddings = await a.embedder.embed(chunks.map((c) => c.text))
  chunks.forEach((c, i) => (c.embedding = embeddings[i]))
  ;(chunks as unknown as { parser: string }).parser = parsed.parser
  // File first: a document that is indexed but unreadable is worse than one
  // that is stored but not yet indexed.
  await getFileStore().put(session, fileName, data)
  await a.store.upsert(session, fileName, chunks)
  return { name: fileName, chunks: chunks.length, pages: parsed.pages.length, parser: parsed.parser }
}

export async function listDocs(session: string): Promise<DocSummary[]> {
  return getAdapters().store.list(scopesFor(session))
}

export async function removeDoc(session: string, fileName: string): Promise<boolean> {
  if (session === PUBLIC_SESSION) return false
  const removed = await getAdapters().store.remove(session, fileName)
  if (removed) await getFileStore().remove(session, fileName)
  return removed
}

export async function retrieve(sessions: string[], question: string, k = 4) {
  const a = getAdapters()
  const [q] = a.embedder.embedQuery ? await a.embedder.embedQuery([question]) : await a.embedder.embed([question])
  const candidates = await a.store.query(sessions, q, 12)
  return a.reranker.rerank(question, candidates, k)
}

export function toCitations(chunks: Awaited<ReturnType<typeof retrieve>>, question: string): Citation[] {
  return chunks.map((c, i) => ({
    n: i + 1,
    document: c.docName,
    page: c.page,
    section: c.section,
    quote: bestPassage(c, question),
    score: Math.round(c.score * 1000) / 1000,
  }))
}

// --- shared sample library ---------------------------------------------------
// A stranger who opens the demo should be able to ask something immediately,
// so the repository ships two sample documents (English and Arabic) and they
// are indexed into the public session on first use. Idempotent: the promise is
// memoised, and a failure is logged instead of breaking the request.
let samplesReady: Promise<{ loaded: string[]; failed: string[] }> | null = null

export function ensureSamples(env: NodeJS.ProcessEnv = process.env) {
  if (!samplesReady) samplesReady = loadSamples(env)
  return samplesReady
}

async function loadSamples(env: NodeJS.ProcessEnv) {
  const loaded: string[] = []
  const failed: string[] = []
  const dir = env.RAG_SAMPLES_DIR ?? "samples"
  try {
    const existing = await getAdapters().store.list([PUBLIC_SESSION])
    if (existing.length > 0) return { loaded: existing.map((d) => d.name), failed }
    const entries = await readdir(dir)
    for (const entry of entries.sort()) {
      if (!/\.(txt|md|pdf|docx)$/i.test(extname(entry))) continue
      try {
        const data = new Uint8Array(await readFile(join(dir, entry)))
        await ingest(PUBLIC_SESSION, entry, data)
        loaded.push(entry)
      } catch (e) {
        failed.push(`${entry}: ${e instanceof Error ? e.message : "failed"}`)
        console.error("[samples] could not index", entry, e)
      }
    }
  } catch (e) {
    // No samples directory in this deployment: the app still works, a visitor
    // just uploads their own file first.
    console.warn("[samples] skipped:", e instanceof Error ? e.message : e)
  }
  return { loaded, failed }
}

export function healthReport(env: NodeJS.ProcessEnv = process.env) {
  return {
    ok: true,
    version: env.RAG_VERSION ?? "dev",
    adapters: adapterReport(),
    limits: limitsReport(env),
    sampleDir: env.RAG_SAMPLES_DIR ?? "samples",
    uptimeSec: Math.round(process.uptime()),
  }
}
