import type { Embedder } from "../types.ts"

// Embedding provider chain: free hosted tiers tried in order, local hash last.
// Each provider is a small fetch call; the chain remembers the last provider
// that worked and starts there next time. A provider that errors (bad key,
// rate limit, outage) is skipped for that call, not permanently.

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

// Chain: providers in order, then the local fallback embedder.
// NOTE: providers produce different dimensions; switching providers means
// re-indexing (re-upload) documents, which the README states.
export function chainEmbedder(providers: EmbedProvider[], local: Embedder): Embedder {
  let lastGood = -1
  let lastUsed = local.name
  return {
    get name() {
      return lastGood >= 0 ? `chain (${lastUsed})` : `chain (${lastUsed}, local fallback)`
    },
    dim: providers[0]?.dim ?? local.dim,
    embed(texts: string[]) {
      return this.embedWithType!(texts, "document")
    },
    embedQuery(texts: string[]) {
      return this.embedWithType!(texts, "query")
    },
    async embedWithType(texts: string[], inputType: "document" | "query") {
      const order = providers.map((_, i) => i)
      if (lastGood >= 0) order.splice(order.indexOf(lastGood), 1), order.unshift(lastGood)
      for (const i of order) {
        try {
          const out = await providers[i].embed(texts, inputType)
          lastGood = i
          lastUsed = providers[i].name
          return out
        } catch {
          // try the next provider
        }
      }
      lastGood = -1
      lastUsed = local.name
      return local.embed(texts)
    },
  }
}
