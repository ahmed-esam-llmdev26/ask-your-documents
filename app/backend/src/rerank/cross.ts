import type { Reranker } from "../types.ts"

// Real adapter: a ~1.6B cross-encoder reranker behind a TEI-compatible /rerank
// endpoint (RERANK_URL/RERANK_MODEL, e.g. a bge/jina-class ~1.6B reranker on
// GPU). Not used in the no-keys demo.
export function createCrossEncoderReranker(baseUrl: string, model: string): Reranker {
  return {
    name: `cross-encoder (${model})`,
    async rerank(query, chunks, k) {
      const res = await fetch(`${baseUrl}/rerank`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query, texts: chunks.map((c) => c.text) }),
      })
      if (!res.ok) throw new Error(`rerank: HTTP ${res.status}`)
      const scores = (await res.json()) as { index: number; score: number }[]
      return scores
        .sort((a, b) => b.score - a.score)
        .slice(0, k)
        .map((s) => ({ ...chunks[s.index], score: s.score }))
    },
  }
}
