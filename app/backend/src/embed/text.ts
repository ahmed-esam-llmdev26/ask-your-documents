import type { Embedder } from "../types.ts"

// Real adapter: a text embedding model behind an OpenAI-compatible
// /v1/embeddings endpoint (vLLM, TEI, Ollama; EMBEDDINGS_URL/EMBEDDINGS_MODEL/
// EMBEDDINGS_API_KEY). This is the document-text embedder for the pipeline.
// NOTE: Mistral Multimodal Embed 1B (Clipstral) is wired separately in
// embed/clipstral.ts for natural images/video only - this release excludes
// documents and OCR-heavy content, so it is never used on the document route.
export function createTextEmbedder(baseUrl: string, model: string, apiKey?: string): Embedder {
  return {
    name: `text-embed (${model})`,
    dim: 0,
    async embed(texts) {
      const res = await fetch(`${baseUrl}/v1/embeddings`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
        body: JSON.stringify({ model, input: texts }),
      })
      if (!res.ok) throw new Error(`embeddings: HTTP ${res.status}`)
      const json = (await res.json()) as { data: { embedding: number[] }[] }
      return json.data.map((d) => d.embedding)
    },
  }
}
