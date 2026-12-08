import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import { cosine } from "../embed/local.ts"
import type { Chunk, DocSummary, VectorStore } from "../types.ts"

// Local fallback store: a JSON file on disk. The pgvector adapter
// (store/pgvector.ts) is the production path; see store/migrations/.
// Rows are namespaced by session so one visitor never sees another visitor's
// documents; the shared sample library lives in the "public" session.
interface Row { session: string; docName: string; addedAt: string; parser: string; chunk: Chunk }

export function createLocalStore(path: string): VectorStore {
  let rows: Row[] | null = null
  const load = async () => {
    if (rows) return rows
    try {
      const parsed = JSON.parse(await readFile(path, "utf8")) as Row[]
      rows = Array.isArray(parsed) ? parsed : []
    } catch {
      rows = []
    }
    return rows
  }
  // Write to a sibling file and rename, so a crash mid-write cannot leave a
  // truncated store behind.
  const save = async () => {
    await mkdir(dirname(path), { recursive: true })
    const tmp = `${path}.tmp`
    await writeFile(tmp, JSON.stringify(rows))
    await rename(tmp, path)
  }
  return {
    name: "local-json",
    async upsert(session, docName, chunks) {
      const all = await load()
      const parser = (chunks as unknown as { parser?: string }).parser ?? "unknown"
      const addedAt = new Date().toISOString()
      const kept = all.filter((r) => !(r.session === session && r.docName === docName))
      rows = [...kept, ...chunks.map((chunk) => ({ session, docName, addedAt, parser, chunk }))]
      await save()
    },
    async query(sessions, embedding, k) {
      const all = await load()
      const wanted = new Set(sessions)
      return all
        .filter((r) => wanted.has(r.session))
        .map((r) => ({ ...r.chunk, score: cosine(embedding, r.chunk.embedding ?? []) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, k)
    },
    async list(sessions) {
      const all = await load()
      const wanted = new Set(sessions)
      const byDoc = new Map<string, DocSummary>()
      for (const r of all) {
        if (!wanted.has(r.session)) continue
        const key = `${r.session}/${r.docName}`
        const cur = byDoc.get(key)
        if (cur) cur.chunks += 1
        else byDoc.set(key, { name: r.docName, chunks: 1, addedAt: r.addedAt, parser: r.parser, session: r.session })
      }
      return [...byDoc.values()].sort((a, b) => b.addedAt.localeCompare(a.addedAt))
    },
    async remove(session, docName) {
      const all = await load()
      const kept = all.filter((r) => !(r.session === session && r.docName === docName))
      if (kept.length === all.length) return false
      rows = kept
      await save()
      return true
    },
  }
}
