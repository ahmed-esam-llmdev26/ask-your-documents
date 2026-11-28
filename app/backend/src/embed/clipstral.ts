import { UnsupportedError, type Embedder } from "../types.ts"

// Mistral Multimodal Embed 1B ("Clipstral"). OPTIONAL, for natural images and
// video retrieval only: this model release explicitly excludes documents and
// OCR-heavy content, so the document pipeline never calls it and the UI makes
// no chart/scanned-page visual retrieval claims.
// Model: https://huggingface.co/mistralai/Mistral-Multimodal-Embed-1B
export function createClipstralEmbedder(baseUrl: string, model = "mistral-multimodal-embed-1b", apiKey?: string): Embedder {
  return {
    name: `clipstral (${model}, images/video only)`,
    dim: 0,
    async embed() {
      throw new UnsupportedError("Clipstral is wired for image/video embeddings only and is not part of the document pipeline in this demo.")
    },
  }
}
