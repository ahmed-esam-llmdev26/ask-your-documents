import { NextResponse, type NextRequest } from "next/server"
import { createUIMessageStream, createUIMessageStreamResponse } from "ai"
import { adapterReport, ensureSamples, getAdapters, retrieve, toCitations } from "@backend/pipeline.ts"
import { authorized, clientKey, getDailyBudget, limitsReport, rateLimit, validateQuestion } from "@backend/limits.ts"
import { scopesFor } from "@backend/sessions.ts"
import { buildRetrievalQuery } from "@backend/chat.ts"
import { UnsupportedError, type Turn } from "@backend/types.ts"
import { readSession, withSession } from "@/lib/session"

export const maxDuration = 60

// Streaming chat: retrieve -> rerank -> generate. Citations travel as a
// structured data part (data-citations): document, page, section and the
// quoted passage itself.

interface IncomingPart { type?: string; text?: string }
interface IncomingMessage { role?: string; parts?: IncomingPart[] }

function textOf(message: IncomingMessage | undefined): string {
  if (!message?.parts) return ""
  return message.parts
    .filter((p) => p?.type === "text" && typeof p.text === "string")
    .map((p) => p.text as string)
    .join(" ")
    .trim()
}

function historyOf(messages: IncomingMessage[]): Turn[] {
  return messages
    .slice(0, -1)
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({ role: m.role as Turn["role"], text: textOf(m).slice(0, 1200) }))
    .filter((t) => t.text.length > 0)
    .slice(-8)
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const info = readSession(req)
  const limits = limitsReport()
  const perVisitor = rateLimit(`chat:${clientKey(req)}`, limits.chatPerMinute)
  if (!perVisitor.ok) {
    return withSession(
      NextResponse.json(
        { error: `That is a lot of questions at once. Try again in ${perVisitor.retryAfterSec}s.` },
        { status: 429, headers: { "retry-after": String(perVisitor.retryAfterSec) } },
      ),
      info,
    )
  }

  let body: { messages?: IncomingMessage[] }
  try {
    body = (await req.json()) as { messages?: IncomingMessage[] }
  } catch {
    return withSession(NextResponse.json({ error: "Send a JSON body with a messages array." }, { status: 400 }), info)
  }
  const messages = Array.isArray(body?.messages) ? body.messages : []
  if (messages.length === 0) {
    return withSession(NextResponse.json({ error: "Ask a question first." }, { status: 400 }), info)
  }

  let question: string
  try {
    question = validateQuestion(textOf(messages[messages.length - 1]))
  } catch (e) {
    if (e instanceof UnsupportedError) return withSession(NextResponse.json({ error: e.message }, { status: 422 }), info)
    throw e
  }

  const budget = getDailyBudget().take("chat", limits.chatsPerDay)
  if (!budget.ok) {
    return withSession(
      NextResponse.json(
        {
          error: "The public demo has answered its questions for today. It resets at midnight UTC. Run it locally with your own key to keep going.",
          dailyCapReached: true,
        },
        { status: 429, headers: { "x-demo-chats-remaining": "0" } },
      ),
      info,
    )
  }

  const history = historyOf(messages)
  let chunks: Awaited<ReturnType<typeof retrieve>>
  try {
    await ensureSamples()
    chunks = await retrieve(scopesFor(info.session), buildRetrievalQuery(question, history), 4)
  } catch (e) {
    getDailyBudget().refund("chat")
    return withSession(
      NextResponse.json(
        { error: "Could not search the documents just now. Please try again.", detail: e instanceof Error ? e.message : String(e) },
        { status: 503 },
      ),
      info,
    )
  }

  const citations = toCitations(chunks, question)
  const { generator } = getAdapters()

  const stream = createUIMessageStream({
    execute: async ({ writer }) => {
      writer.write({ type: "data-adapters", id: "adapters", data: adapterReport() })
      writer.write({ type: "data-citations", id: "citations", data: citations })
      writer.write({ type: "text-start", id: "answer" })
      if (chunks.length === 0) {
        writer.write({
          type: "text-delta",
          id: "answer",
          delta: "There is nothing indexed to search yet. Upload a PDF, DOCX, Markdown, text, HTML, CSV or JSON file, or ask about one of the sample documents.",
        })
        writer.write({ type: "text-end", id: "answer" })
        return
      }
      try {
        await generator.streamAnswer(
          question,
          chunks,
          async (delta) => {
            writer.write({ type: "text-delta", id: "answer", delta })
          },
          { history },
        )
      } catch (e) {
        writer.write({
          type: "data-error",
          id: "error",
          data: { message: `The answer stopped early (${e instanceof Error ? e.message : "provider error"}). Try again, or ask a shorter question.` },
        })
      }
      writer.write({ type: "text-end", id: "answer" })
    },
  })

  const res = createUIMessageStreamResponse({ stream })
  res.headers.set("x-ratelimit-limit", String(perVisitor.limit))
  res.headers.set("x-ratelimit-remaining", String(perVisitor.remaining))
  res.headers.set("x-demo-chats-remaining", String(Math.max(0, budget.cap - budget.used)))
  return withSession(res, info)
}
