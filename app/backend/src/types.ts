// Shared contracts for the RAG backend. Every stage is an interface with one
// real adapter (config-driven, needs an endpoint/key/GPU) and one local
// fallback so the demo runs with no keys and no GPU.

export interface ParsedPage { page: number | null; text: string }
export interface ParsedDoc { name: string; pages: ParsedPage[]; parser: string }

export interface Chunk {
  id: string
  docName: string
  page: number | null
  section: string | null
  index: number
  text: string
  embedding?: number[]
}

export interface Citation {
  n: number
  document: string
  page: number | null
  section: string | null
  quote: string
  score: number
}

export class UnsupportedError extends Error {}

export interface Parser {
  name: string
  parse(fileName: string, data: Uint8Array): Promise<ParsedDoc>
}

export interface Embedder {
  name: string
  dim: number
  embed(texts: string[]): Promise<number[][]>
  // Optional separate path for query embeddings (providers with an
  // input_type distinction). retrieve() uses it when present.
  embedQuery?(texts: string[]): Promise<number[][]>
}

export interface VectorStore {
  name: string
  upsert(docName: string, chunks: Chunk[]): Promise<void>
  query(embedding: number[], k: number): Promise<(Chunk & { score: number })[]>
  list(): Promise<{ name: string; chunks: number; addedAt: string; parser: string }[]>
}

export interface Reranker {
  name: string
  rerank(query: string, chunks: (Chunk & { score: number })[], k: number): Promise<(Chunk & { score: number })[]>
}

export interface Generator {
  name: string
  // Streams the answer, writing [n] markers that reference the cited chunks.
  streamAnswer(
    query: string,
    cited: (Chunk & { score: number })[],
    write: (delta: string) => void | Promise<void>,
  ): Promise<string>
}
