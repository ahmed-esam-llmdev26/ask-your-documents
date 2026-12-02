import { chunkDocument } from "./chunk.ts"
import { resolveAdapters, type Adapters } from "./config.ts"
import { resolveFileStore, type FileStore } from "./store/files.ts"
import type { Citation } from "./types.ts"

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

export async function ingest(fileName: string, data: Uint8Array) {
  const a = getAdapters()
  await getFileStore().put(fileName, data)
  const parsed = await a.parser.parse(fileName, data)
  const chunks = chunkDocument(parsed)
  const embeddings = await a.embedder.embed(chunks.map((c) => c.text))
  chunks.forEach((c, i) => (c.embedding = embeddings[i]))
  ;(chunks as unknown as { parser: string }).parser = parsed.parser
  await a.store.upsert(fileName, chunks)
  return { name: fileName, chunks: chunks.length, pages: parsed.pages.length, parser: parsed.parser }
}

export async function retrieve(question: string, k = 4) {
  const a = getAdapters()
  const [q] = a.embedder.embedQuery ? await a.embedder.embedQuery([question]) : await a.embedder.embed([question])
  const candidates = await a.store.query(q, 12)
  return a.reranker.rerank(question, candidates, k)
}

export function toCitations(chunks: Awaited<ReturnType<typeof retrieve>>): Citation[] {
  return chunks.map((c, i) => ({
    n: i + 1,
    document: c.docName,
    page: c.page,
    section: c.section,
    quote: c.text,
    score: Math.round(c.score * 1000) / 1000,
  }))
}
