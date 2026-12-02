import type { Chunk, Reranker } from "../types.ts"

// Cohere rerank API (free trial key). rerank-multilingual-v3.0 covers Arabic.
export function createCohereReranker(apiKey: string, model = "rerank-multilingual-v3.0"): Reranker {
  return {
    name: `cohere/${model}`,
    async rerank(query, chunks, k) {
      const res = await fetch("https://api.cohere.com/v2/rerank", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model, query, documents: chunks.map((c) => c.text), top_n: k }),
      })
      if (!res.ok) throw new Error(`cohere rerank -> HTTP ${res.status}`)
      const json = await res.json()
      return (json.results as { index: number; relevance_score: number }[]).map((r) => ({
        ...chunks[r.index],
        score: r.relevance_score,
      }))
    },
  }
}

// Chain: rerankers in order, local lexical scorer last. A provider that
// errors is skipped for that call.
export function chainReranker(rerankers: Reranker[]): Reranker {
  let lastUsed = rerankers[rerankers.length - 1]?.name ?? "none"
  return {
    get name() {
      return `rerank-chain (${lastUsed})`
    },
    async rerank(query, chunks, k) {
      for (const r of rerankers) {
        try {
          const out = await r.rerank(query, chunks, k)
          lastUsed = r.name
          return out
        } catch {
          // next
        }
      }
      return chunks.slice(0, k)
    },
  }
}
