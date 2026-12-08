// Sentence splitting shared by the extractive generator and the citation
// highlighter. Every span keeps its exact offsets so anything we show a
// reader is a verbatim slice of the chunk it cites, never a paraphrase.

export interface Span { start: number; end: number; text: string }

// A sentence ends at . ! ? ؟ followed by whitespace, or at a line break.
// Arabic question marks and the Arabic comma are handled alongside ASCII.
const BOUNDARY = /(?<=[.!?؟])\s+|\n+/g

export function sentenceSpans(text: string): Span[] {
  const spans: Span[] = []
  let start = 0
  BOUNDARY.lastIndex = 0
  const push = (from: number, to: number) => {
    const raw = text.slice(from, to)
    const lead = raw.length - raw.trimStart().length
    const body = raw.trim()
    if (!body) return
    spans.push({ start: from + lead, end: from + lead + body.length, text: body })
  }
  for (let m = BOUNDARY.exec(text); m; m = BOUNDARY.exec(text)) {
    push(start, m.index)
    start = m.index + m[0].length
  }
  push(start, text.length)
  return spans
}

// Whole sentences only. Drops heading lines (short, no sentence-ending
// punctuation, mostly capitalised), mid-sentence fragments left by a chunk
// boundary (they start lowercase), and stubs.
export function sentencesOf(text: string): string[] {
  return sentenceSpans(text)
    .map((s) => s.text)
    .filter((s) => {
      if (s.split(/\s+/).length < 5) return false
      if (/^[a-z]/.test(s)) return false
      const words = s.split(/\s+/)
      const capitalized = words.filter((w) => /^[A-Z]/.test(w)).length
      if (words.length <= 6 && capitalized / words.length > 0.6) return false
      return true
    })
}

export function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 1)
}

// Words too common to tell one passage from another, in English and Arabic.
const STOP = new Set([
  "the", "and", "for", "are", "was", "were", "what", "when", "where", "which", "who", "how", "why", "does", "did",
  "with", "that", "this", "these", "those", "from", "have", "has", "had", "will", "would", "should", "can", "could",
  "about", "into", "there", "their", "them", "then", "than", "they", "you", "your", "our", "its", "his", "her",
  "any", "all", "not", "but", "out", "per", "may", "must", "shall", "been", "being", "more", "most", "much",
  "من", "في", "على", "الى", "إلى", "عن", "أن", "ان", "هو", "هي", "ما", "ماذا", "متى", "كيف", "هل", "مع", "هذا",
  "هذه", "ذلك", "التي", "الذي", "كان", "يكون", "أو", "او", "ثم", "كل", "بعد", "قبل", "بين",
])

export function contentWords(text: string): string[] {
  return words(text).filter((t) => !STOP.has(t))
}
