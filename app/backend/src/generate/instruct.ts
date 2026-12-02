import type { Generator } from "../types.ts"

// Real adapter: an open instruct model behind an OpenAI-compatible
// /v1/chat/completions endpoint (GENERATION_URL/GENERATION_MODEL/
// GENERATION_API_KEY; vLLM or Ollama, e.g. a Qwen/Llama instruct model).
// Streams deltas and is instructed to cite passages as [n]. Models sometimes
// emit full-width brackets (【1】); deltas are normalized to ASCII [1] so the
// citation chip parser always recognizes them.
const normalize = (s: string) => s.replace(/【(\d+)】/g, "[$1]")

export function createInstructGenerator(baseUrl: string, model: string, apiKey?: string, extraBody: Record<string, unknown> = {}): Generator {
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
          ...extraBody,
          messages: [
            { role: "system", content: "Answer only from the provided passages. Write plain text: no markdown, no asterisks, no headings. Cite every claim with an inline marker in exactly this form: [1], [2]. Never use any other bracket style. If the passages do not answer the question, say so. Answer in the language of the question." },
            { role: "user", content: `Passages:\n${context}\n\nQuestion: ${query}` },
          ],
        }),
      })
      if (!res.ok || !res.body) throw new Error(`generate: HTTP ${res.status}`)
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = ""
      let answer = ""
      // Deltas can split a 【1】 marker across chunks, so hold back a trailing
      // partial marker and only write complete, normalized text.
      let pending = ""
      const flush = async (fin: boolean) => {
        let upto = pending.length
        const tail = pending.match(/【\d{0,2}$/)
        if (tail && !fin) upto = tail.index!
        if (upto <= 0) return
        const out = normalize(pending.slice(0, upto))
        answer += out
        await write(out)
        pending = pending.slice(upto)
      }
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
            if (delta) { pending += delta; await flush(false) }
          } catch { /* partial json line */ }
        }
      }
      await flush(true)
      return answer
    },
  }
}
