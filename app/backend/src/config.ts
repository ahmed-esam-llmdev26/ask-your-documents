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
import { chainEmbedder, cohereProvider, googleProvider, mistralProvider, type EmbedProvider } from "./embed/chain.ts"
import { chainReranker, createCohereReranker } from "./rerank/cohere.ts"
import { chainGenerator } from "./generate/chain.ts"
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
  let generator =
    env.GENERATE_ADAPTER === "instruct" && env.GENERATION_URL
      ? createInstructGenerator(env.GENERATION_URL, env.GENERATION_MODEL ?? "instruct", env.GENERATION_API_KEY)
      : localGenerator
  // Provider chains: free hosted tiers first, local fallbacks last. Enabled
  // with EMBED_ADAPTER=chain / RERANK_ADAPTER=chain / GENERATE_ADAPTER=chain;
  // each stage uses whichever keys are present and reports who served.
  let embedderOut = embedder
  if (env.EMBED_ADAPTER === "chain") {
    const providers: EmbedProvider[] = []
    if (env.GOOGLE_AI_STUDIO_KEY) providers.push(googleProvider(env.GOOGLE_AI_STUDIO_KEY))
    if (env.COHERE_API_KEY) providers.push(cohereProvider(env.COHERE_API_KEY))
    if (env.MISTRAL_API_KEY) providers.push(mistralProvider(env.MISTRAL_API_KEY))
    if (providers.length > 0) {
      embedderOut = chainEmbedder(providers, localEmbedder)
    }
  }
  let rerankerOut = reranker
  if (env.RERANK_ADAPTER === "chain" && env.COHERE_API_KEY) {
    rerankerOut = chainReranker([createCohereReranker(env.COHERE_API_KEY), localReranker])
  }
  if (env.GENERATE_ADAPTER === "chain") {
    const gens: Generator[] = []
    if (env.GROQ_API_KEY) gens.push(createInstructGenerator("https://api.groq.com/openai", env.GROQ_MODEL ?? "openai/gpt-oss-120b", env.GROQ_API_KEY, { reasoning_effort: "low" }))
    if (env.NVIDIA_API_KEY) gens.push(createInstructGenerator("https://integrate.api.nvidia.com", env.NVIDIA_MODEL ?? "z-ai/glm-5.3-flash", env.NVIDIA_API_KEY))
    if (env.MISTRAL_API_KEY) gens.push(createInstructGenerator("https://api.mistral.ai", "mistral-small-latest", env.MISTRAL_API_KEY))
    gens.push(localGenerator)
    if (gens.length > 1) generator = chainGenerator(gens)
  }
  return { parser, embedder: embedderOut, store, reranker: rerankerOut, generator }
}
