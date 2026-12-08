import type { Turn } from "./types.ts"

// A one or two word follow-up ("and the notice period?") carries almost none
// of its own context. Retrieval then runs on the previous question plus this
// one, while the model still sees the exact question the visitor typed.
export function buildRetrievalQuery(question: string, history: Turn[]): string {
  const wordCount = question.split(/\s+/).filter(Boolean).length
  if (wordCount > 4) return question
  const previous = history.filter((t) => t.role === "user").slice(-1)[0]
  return previous ? `${previous.text} ${question}` : question
}
