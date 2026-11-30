import { tokens } from "../embed/local.ts"
import type { Generator } from "../types.ts"

// Local fallback generator: EXTRACTIVE, not a language model. It quotes whole
// sentences from the top chunks and cites them. The production path is an
// open instruct model (generate/instruct.ts).

// Whole sentences only: split on sentence punctuation and on numbered
// headings, then drop anything that is not a real sentence - heading lines
// (mostly capitalized, no verb), mid-sentence fragments from chunk boundaries
// (start lowercase), and stubs shorter than a few words.
function sentencesOf(text: string): string[] {
  return text
    .split(/(?<=[.!?؟])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => {
      if (s.split(/\s+/).length < 5) return false
      if (/^[a-z]/.test(s)) return false
      const words = s.split(/\s+/)
      const capitalized = words.filter((w) => /^[A-Z]/.test(w)).length
      if (words.length <= 6 && capitalized / words.length > 0.6) return false
      return true
    })
}

function bestSentences(text: string, qTokens: string[], n: number): string[] {
  const scored = sentencesOf(text).map((s) => {
    const st = new Set(tokens(s))
    return { s, score: qTokens.filter((t) => st.has(t)).length }
  })
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .map((x) => (/[.!?؟]$/.test(x.s) ? x.s : x.s + "."))
}

export const localGenerator: Generator = {
  name: "local-extractive (quotes passages, no LLM)",
  async streamAnswer(query, cited, write) {
    const q = tokens(query)
    const sentences: { text: string; n: number }[] = []
    cited.forEach((c, i) => {
      const picked = bestSentences(c.text, q, 1)
      if (picked.length > 0) sentences.push({ text: picked[0], n: i + 1 })
    })
    let answer: string
    if (sentences.length === 0) {
      answer = "No indexed document passage answers that question yet."
    } else {
      const quoted = sentences.map((s) => `${s.text} [${s.n}]`).join(" ")
      answer =
        `Based on ${cited.length === 1 ? "a passage in" : "passages in"} ${cited[0].docName}: ${quoted} ` +
        "This demo answer is extractive: it quotes the retrieved passages instead of writing new prose. Connect an instruct model for generated answers."
    }
    for (const word of answer.split(" ")) {
      await write(word + " ")
      await new Promise((r) => setTimeout(r, 12))
    }
    return answer
  },
}
