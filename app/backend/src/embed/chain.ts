import type { Embedder } from "../types.ts"

// Embedding provider chain: free hosted tiers tried in order, local hash last.
// Each provider is a small fetch call; the chain remembers the last provider
// that worked and starts there next time. A provider that errors (bad key,
// rate limit, outage) is skipped for that call, not permanently.
//
// Dimension safety: vectors from different providers are not comparable, so
// once a provider has produced vectors the chain only accepts providers with
// the same dimension. Mixing them silently is how a RAG app returns confident
// nonsense.

export interface EmbedProvider {
  name: string
  dim: number
  embed(texts: string[], inputType: "document" | "query"): Promise<number[][]>
}

async function post(url: string, key: string | undefined, body: unknown): Promise<Response> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`)
  return res
}

// Google AI Studio, OpenAI-compatible embeddings endpoint (free tier).
export function googleProvider(apiKey: string): EmbedProvider {
  return {
    name: "google/gemini-embedding-001",
    dim: 3072,
    async embed(texts) {
      const res = await post("https://generativelanguage.googleapis.com/v1beta/openai/embeddings", apiKey, {
        model: "gemini-embedding-001",
        input: texts,
      })
      const json = await res.json()
      return json.data.map((d: { embedding: number[] }) => d.embedding)
    },
  }
}

// Cohere trial key: embed-multilingual-v3.0 covers English and Arabic.
export function cohereProvider(apiKey: string): EmbedProvider {
  return {
    name: "cohere/embed-multilingual-v3.0",
    dim: 1024,
    async embed(texts, inputType) {
      const res = await post("https://api.cohere.com/v2/embed", apiKey, {
        model: "embed-multilingual-v3.0",
        texts,
        input_type: inputType === "query" ? "search_query" : "search_document",
        embedding_types: ["float"],
      })
      const json = await res.json()
      return json.embeddings.float
    },
  }
}

// Mistral free tier, OpenAI-compatible.
export function mistralProvider(apiKey: string): EmbedProvider {
  return {
    name: "mistral/mistral-embed",
    dim: 1024,
    async embed(texts) {
      const res = await post("https://api.mistral.ai/v1/embeddings", apiKey, {
        model: "mistral-embed",
        input: texts,
      })
      const json = await res.json()
      return json.data.map((d: { embedding: number[] }) => d.embedding)
    },
  }
}

// Chain: providers in order, then the local fallback embedder. Providers
// produce different dimensions; switching providers means re-indexing
// (re-uploading) documents, which the README states.
export function chainEmbedder(providers: EmbedProvider[], local: Embedder): Embedder {
  let lastGood = -1
  let lastUsed = local.name
  let servingDim: number | null = null

  const embedWithType = async (texts: string[], inputType: "document" | "query"): Promise<number[][]> => {
    const order = providers.map((_, i) => i)
    if (lastGood >= 0) {
      order.splice(order.indexOf(lastGood), 1)
      order.unshift(lastGood)
    }
    for (const i of order) {
      const provider = providers[i]
      if (servingDim !== null && provider.dim !== servingDim) continue
      try {
        const out = await provider.embed(texts, inputType)
        if (out.length !== texts.length) throw new Error(`${provider.name} returned ${out.length} vectors for ${texts.length} texts`)
        lastGood = i
        lastUsed = provider.name
        servingDim = out[0]?.length ?? provider.dim
        return out
      } catch {
        // try the next provider
      }
    }
    if (servingDim !== null && local.dim !== servingDim) {
      throw new Error(
        `every embedding provider failed and the local fallback (${local.dim}d) does not match the vectors already indexed (${servingDim}d)`,
      )
    }
    lastGood = -1
    lastUsed = local.name
    servingDim = local.dim
    return local.embed(texts)
  }

  return {
    get name() {
      return lastGood >= 0 ? `chain (${lastUsed})` : `chain (${lastUsed}, local fallback)`
    },
    dim: providers[0]?.dim ?? local.dim,
    embed: (texts) => embedWithType(texts, "document"),
    embedQuery: (texts) => embedWithType(texts, "query"),
  }
}
