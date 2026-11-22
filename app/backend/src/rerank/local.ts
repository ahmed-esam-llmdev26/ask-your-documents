import { tokens } from "../embed/local.ts"
import type { Reranker } from "../types.ts"

// Local fallback reranker: term-frequency scoring (BM25-lite) blended with the
// vector score. The production path is a ~1.6B cross-encoder (rerank/cross.ts).
export const localReranker: Reranker = {
  name: "local-lexical (BM25-lite)",
  async rerank(query, chunks, k) {
    const q = tokens(query)
    const scored = chunks.map((c) => {
      const ct = tokens(c.text)
      const counts = new Map<string, number>()
      for (const t of ct) counts.set(t, (counts.get(t) ?? 0) + 1)
      let lex = 0
      for (const t of q) lex += Math.log(1 + (counts.get(t) ?? 0))
      lex = lex / Math.sqrt(ct.length || 1)
      return { ...c, score: 0.5 * c.score + 0.5 * lex }
    })
    return scored.sort((a, b) => b.score - a.score).slice(0, k)
  },
}
