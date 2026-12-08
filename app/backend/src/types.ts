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
  // The passage itself, always a verbatim slice of the cited chunk.
  quote: string
  score: number
}

export interface DocSummary {
  name: string
  chunks: number
  addedAt: string
  parser: string
  session: string
}

export interface Turn {
  role: "user" | "assistant"
  text: string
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
  upsert(session: string, docName: string, chunks: Chunk[]): Promise<void>
  // Searches every session in `sessions` (a visitor's own plus the shared
  // sample library) and never another visitor's documents.
  query(sessions: string[], embedding: number[], k: number): Promise<(Chunk & { score: number })[]>
  list(sessions: string[]): Promise<DocSummary[]>
  remove(session: string, docName: string): Promise<boolean>
}

export interface Reranker {
  name: string
  rerank(query: string, chunks: (Chunk & { score: number })[], k: number): Promise<(Chunk & { score: number })[]>
}

export interface Generator {
  name: string
  // Streams the answer, writing [n] markers that reference the cited chunks.
  // `opts.history` carries earlier turns of the same conversation so a
  // follow-up question ("and the notice period?") can be resolved.
  streamAnswer(
    query: string,
    cited: (Chunk & { score: number })[],
    write: (delta: string) => void | Promise<void>,
    opts?: { history?: Turn[] },
  ): Promise<string>
}
