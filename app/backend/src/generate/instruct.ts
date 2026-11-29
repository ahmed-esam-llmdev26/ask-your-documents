import type { Generator } from "../types.ts"

// Real adapter: an open instruct model behind an OpenAI-compatible
// /v1/chat/completions endpoint (GENERATION_URL/GENERATION_MODEL/
// GENERATION_API_KEY; vLLM or Ollama, e.g. a Qwen/Llama instruct model).
// Streams deltas and is instructed to cite passages as [n].
export function createInstructGenerator(baseUrl: string, model: string, apiKey?: string): Generator {
  return {
    name: `instruct (${model})`,
    async streamAnswer(query, cited, write) {
      const context = cited
        .map((c, i) => `[${i + 1}] ${c.docName}${c.page != null ? `, page ${c.page}` : ""}:\n${c.text}`)
        .join("\n\n")
      const res = await fetch(`${baseUrl}/v1/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
        body: JSON.stringify({
          model,
          stream: true,
          messages: [
            { role: "system", content: "Answer only from the provided passages. Cite every claim inline as [n] matching the passage numbers. If the passages do not answer the question, say so." },
            { role: "user", content: `Passages:\n${context}\n\nQuestion: ${query}` },
          ],
        }),
      })
      if (!res.ok || !res.body) throw new Error(`generate: HTTP ${res.status}`)
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = ""
      let answer = ""
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        const lines = buf.split("\n")
        buf = lines.pop() ?? ""
        for (const line of lines) {
          if (!line.startsWith("data: ") || line === "data: [DONE]") continue
          try {
            const delta = JSON.parse(line.slice(6)).choices?.[0]?.delta?.content
            if (delta) { answer += delta; await write(delta) }
          } catch { /* partial json line */ }
        }
      }
      return answer
    },
  }
}
