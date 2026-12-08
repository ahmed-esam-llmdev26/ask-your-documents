import { contentWords, sentenceSpans, words } from "./sentences.ts"
import type { Chunk } from "./types.ts"

// Picks the passage inside a retrieved chunk that actually answers the
// question, so a citation points at the sentence instead of a 900-character
// block. The result is always a verbatim slice of the chunk: offsets come
// from sentenceSpans, nothing is rewritten.
const MAX_QUOTE_CHARS = 420
const MIN_QUOTE_CHARS = 60

function scoreSentence(sentence: string, queryWords: Set<string>): number {
  const inSentence = new Set(words(sentence))
  let hits = 0
  for (const w of queryWords) if (inSentence.has(w)) hits += 1
  // Prefer the densest sentence, not the longest one.
  return hits === 0 ? 0 : hits + hits / Math.max(1, Math.sqrt(inSentence.size))
}

export function bestPassage(chunk: Pick<Chunk, "text">, question: string): string {
  const text = chunk.text
  const queryWords = new Set(contentWords(question))
  const spans = sentenceSpans(text)
  if (spans.length === 0) return text.trim()

  let best = 0
  let bestScore = -1
  spans.forEach((span, i) => {
    const s = scoreSentence(span.text, queryWords)
    if (s > bestScore) {
      bestScore = s
      best = i
    }
  })

  // Grow the window with neighbouring sentences while it stays readable, so a
  // two-sentence answer is quoted whole instead of half.
  let from = best
  let to = best
  const len = () => spans[to].end - spans[from].start
  while (len() < MIN_QUOTE_CHARS) {
    const canNext = to + 1 < spans.length && spans[to + 1].end - spans[from].start <= MAX_QUOTE_CHARS
    const canPrev = from > 0 && spans[to].end - spans[from - 1].start <= MAX_QUOTE_CHARS
    if (canNext) to += 1
    else if (canPrev) from -= 1
    else break
  }
  const quote = text.slice(spans[from].start, spans[to].end).trim()
  // Last line of defence: never return something the chunk does not contain.
  return text.includes(quote) ? quote : text.trim()
}
