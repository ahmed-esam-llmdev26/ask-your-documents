import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import { cosine } from "../embed/local.ts"
import type { Chunk, VectorStore } from "../types.ts"

// Local fallback store: a JSON file on disk. The pgvector adapter
// (store/pgvector.ts) is the production path; see store/migrations/001_init.sql.
interface Row { docName: string; addedAt: string; parser: string; chunk: Chunk }

export function createLocalStore(path: string): VectorStore {
  let rows: Row[] | null = null
  const load = async () => {
    if (rows) return rows
    try {
      rows = JSON.parse(await readFile(path, "utf8")) as Row[]
    } catch {
      rows = []
    }
    return rows
  }
  const save = async () => {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, JSON.stringify(rows))
  }
  return {
    name: "local-json",
    async upsert(docName, chunks) {
      const all = await load()
      const existing = all.find((r) => r.docName === docName)
      const kept = all.filter((r) => r.docName !== docName)
      const parser = (chunks as unknown as { parser?: string }[] & { parser?: string }).parser ?? existing?.parser ?? "unknown"
      rows = [...kept, ...chunks.map((chunk) => ({ docName, addedAt: new Date().toISOString(), parser, chunk }))]
      await save()
    },
    async query(embedding, k) {
      const all = await load()
      return all
        .map((r) => ({ ...r.chunk, score: cosine(embedding, r.chunk.embedding ?? []) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, k)
    },
    async list() {
      const all = await load()
      const byDoc = new Map<string, { chunks: number; addedAt: string; parser: string }>()
      for (const r of all) {
        const cur = byDoc.get(r.docName)
        if (cur) cur.chunks += 1
        else byDoc.set(r.docName, { chunks: 1, addedAt: r.addedAt, parser: r.parser })
      }
      return [...byDoc.entries()].map(([name, v]) => ({ name, ...v }))
    },
  }
}
