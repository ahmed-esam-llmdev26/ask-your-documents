import type { Embedder } from "../types.ts"

// Local fallback embedder: deterministic hashing bag-of-words vector.
// NOT semantic: it ranks keyword overlap only. Swap for a real text embedder
// (embed/text.ts) when an endpoint is configured.
const DIM = 256

function hash(token: string): number {
  let h = 2166136261
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

export function tokens(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9\u0600-\u06ff]+/i).filter((t) => t.length > 1)
}

export const localEmbedder: Embedder = {
  name: "local-hash (keyword overlap, not semantic)",
  dim: DIM,
  async embed(texts: string[]) {
    return texts.map((text) => {
      const v = new Array(DIM).fill(0)
      for (const t of tokens(text)) v[hash(t) % DIM] += 1
      const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1
      return v.map((x) => x / norm)
    })
  },
}

export function cosine(a: number[], b: number[]): number {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}
