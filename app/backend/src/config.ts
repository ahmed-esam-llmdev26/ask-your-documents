import { createDoclingParser } from "./parse/docling.ts"
import { localParser } from "./parse/local.ts"
import { localEmbedder } from "./embed/local.ts"
import { createTextEmbedder } from "./embed/text.ts"
import { createLocalStore } from "./store/local.ts"
import { createPgVectorStore } from "./store/pgvector.ts"
import { localReranker } from "./rerank/local.ts"
import { createCrossEncoderReranker } from "./rerank/cross.ts"
import { localGenerator } from "./generate/local.ts"
import { createInstructGenerator } from "./generate/instruct.ts"
import type { Embedder, Generator, Parser, Reranker, VectorStore } from "./types.ts"

export interface Adapters {
  parser: Parser
  embedder: Embedder
  store: VectorStore
  reranker: Reranker
  generator: Generator
}

// Adapter selection is env-driven. Defaults are the local fallbacks so the
// demo runs with no keys and no GPU. See README "What runs with no keys".
export function resolveAdapters(env: NodeJS.ProcessEnv = process.env): Adapters {
  const parser =
    env.PARSE_ADAPTER === "docling" && env.DOCLING_URL ? createDoclingParser(env.DOCLING_URL) : localParser
  const embedder =
    env.EMBED_ADAPTER === "text" && env.EMBEDDINGS_URL
      ? createTextEmbedder(env.EMBEDDINGS_URL, env.EMBEDDINGS_MODEL ?? "text-embedding", env.EMBEDDINGS_API_KEY)
      : localEmbedder
  const store =
    env.RAG_STORE === "pgvector" && env.DATABASE_URL
      ? createPgVectorStore(env.DATABASE_URL, embedder.dim || 256)
      : createLocalStore(env.RAG_LOCAL_STORE ?? "backend/.data/store.json")
  const reranker =
    env.RERANK_ADAPTER === "cross" && env.RERANK_URL
      ? createCrossEncoderReranker(env.RERANK_URL, env.RERANK_MODEL ?? "rerank-1.6b")
      : localReranker
  const generator =
    env.GENERATE_ADAPTER === "instruct" && env.GENERATION_URL
      ? createInstructGenerator(env.GENERATION_URL, env.GENERATION_MODEL ?? "instruct", env.GENERATION_API_KEY)
      : localGenerator
  return { parser, embedder, store, reranker, generator }
}
