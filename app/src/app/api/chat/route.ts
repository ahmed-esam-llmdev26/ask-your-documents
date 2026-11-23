import { NextResponse } from "next/server"
import { createUIMessageStream, createUIMessageStreamResponse } from "ai"
import { adapterReport, getAdapters, retrieve, toCitations } from "@backend/pipeline.ts"
import { authorized, clientKey, rateLimit } from "@backend/guard.ts"

export const maxDuration = 60

// Streaming chat: retrieve -> rerank -> generate. Citations travel as a
// structured data part (data-citations): document, page, quoted passage.
export async function POST(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  if (!rateLimit(clientKey(req), 20)) return NextResponse.json({ error: "rate limit exceeded" }, { status: 429 })
  const { messages } = await req.json()
  const last = messages?.[messages.length - 1]
  const q: string =
    last?.parts?.filter((p: { type: string }) => p.type === "text").map((p: { text: string }) => p.text).join(" ") ?? ""

  const chunks = await retrieve(q, 4)
  const citations = toCitations(chunks)
  const { generator } = getAdapters()

  const stream = createUIMessageStream({
    execute: async ({ writer }) => {
      writer.write({ type: "data-adapters", id: "adapters", data: adapterReport() })
      writer.write({ type: "data-citations", id: "citations", data: citations })
      const id = "answer"
      writer.write({ type: "text-start", id })
      await generator.streamAnswer(q, chunks, async (delta) => {
        writer.write({ type: "text-delta", id, delta })
        await new Promise((r) => setTimeout(r, 12))
      })
      writer.write({ type: "text-end", id })
    },
  })
  return createUIMessageStreamResponse({ stream })
}
