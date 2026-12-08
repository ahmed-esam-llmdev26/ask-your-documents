import { sentencesOf, words } from "../sentences.ts"
import type { Generator } from "../types.ts"

// Local fallback generator: EXTRACTIVE, not a language model. It quotes whole
// sentences from the top chunks and cites them. The production path is an
// open instruct model (generate/instruct.ts).
function bestSentences(text: string, qTokens: string[], n: number): string[] {
  const scored = sentencesOf(text).map((s) => {
    const st = new Set(words(s))
    return { s, score: qTokens.filter((t) => st.has(t)).length }
  })
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .map((x) => (/[.!?؟]$/.test(x.s) ? x.s : x.s + "."))
}

export const localGenerator: Generator = {
  name: "local-extractive (quotes passages, no LLM)",
  async streamAnswer(query, cited, write, opts) {
    // A short follow-up ("and the notice period?") carries little of its own
    // context, so the previous question's words join the scoring.
    const previous = opts?.history?.filter((t) => t.role === "user").slice(-1)[0]?.text ?? ""
    const q = [...new Set([...words(query), ...(query.split(/\s+/).length <= 4 ? words(previous) : [])])]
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
        "This answer is extractive: it quotes the retrieved passages instead of writing new prose. Connect an instruct model for generated answers."
    }
    // Slice the answer at word boundaries so the stream stays incremental
    // without a fake per-word typing delay, and the concatenation is exactly
    // the returned answer.
    for (let i = 0; i < answer.length; ) {
      let end = Math.min(answer.length, i + 140)
      if (end < answer.length) {
        const space = answer.lastIndexOf(" ", end)
        if (space > i) end = space + 1
      }
      await write(answer.slice(i, end))
      i = end
    }
    return answer
  },
}
