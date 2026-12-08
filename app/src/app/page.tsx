"use client"

import { Fragment, useCallback, useEffect, useMemo, useState } from "react"
import { useChat } from "@ai-sdk/react"
import { useStickToBottomContext } from "use-stick-to-bottom"
import { DefaultChatTransport, type UIMessage } from "ai"
import { useUploader } from "@uploadcn/react"
import { FolderUpload } from "@/components/folder-upload"
import { ChatAttachments } from "@/components/chat-attachments"
import { httpAdapter, type UploadedDoc } from "@/lib/http-adapter"
import { Conversation, ConversationContent, ConversationEmptyState } from "@/components/ai-elements/conversation"
import { Message, MessageContent } from "@/components/ai-elements/message"
import { Suggestions, Suggestion } from "@/components/ai-elements/suggestion"

type DocRow = { name: string; chunks: number; addedAt: string; parser: string; session: string }
type Citation = { n: number; document: string; page: number | null; section: string | null; quote: string; score: number }
type Adapters = Record<string, string>
type Limits = {
  chatPerMinute: number
  uploadsPerMinute: number
  chatsPerDay: number
  uploadsPerDay: number
  maxUploadMB: number
  maxDocsPerSession: number
  maxQuestionChars: number
}

const PUBLIC_SESSION = "public"
const ideas = ["Summarise this document", "List the deadlines", "What does it say about payment?"]

function PinToBottom({ watch }: { watch: string }) {
  const { scrollToBottom } = useStickToBottomContext()
  useEffect(() => {
    void scrollToBottom()
  }, [scrollToBottom, watch])
  useEffect(() => {
    const el = document.querySelector(".ak-compose")
    if (!el) return
    const ro = new ResizeObserver(() => void scrollToBottom())
    ro.observe(el)
    return () => ro.disconnect()
  }, [scrollToBottom])
  return null
}

function citationsOf(m: UIMessage): Citation[] {
  const part = m.parts.find((p) => p.type === "data-citations") as { data?: Citation[] } | undefined
  return part?.data ?? []
}

function streamErrorOf(m: UIMessage): string | null {
  const part = m.parts.find((p) => p.type === "data-error") as { data?: { message?: string } } | undefined
  return part?.data?.message ?? null
}

// The transport surfaces a non-2xx body as an Error; when the API sent JSON we
// show its message instead of "An error occurred".
function readableError(error: Error | undefined): string | null {
  if (!error) return null
  const raw = error.message ?? ""
  try {
    const parsed = JSON.parse(raw) as { error?: string }
    if (parsed?.error) return parsed.error
  } catch {
    /* not JSON */
  }
  return raw || "Something went wrong."
}

function Cited({ text, open, onCite }: { text: string; open: number | null; onCite: (n: number) => void }) {
  return (
    <p className="ak-answer">
      {text.split(/(\[\d{1,2}\])/g).map((part, i) => {
        const m = part.match(/^\[(\d{1,2})\]$/)
        if (!m) return <Fragment key={i}>{part}</Fragment>
        const n = Number(m[1])
        return (
          <button key={i} type="button" className="ak-cite" aria-expanded={open === n} aria-label={`Passage ${n}`} onClick={() => onCite(n)}>
            {n}
          </button>
        )
      })}
    </p>
  )
}

export default function Home() {
  const [docs, setDocs] = useState<DocRow[]>([])
  const [adapters, setAdapters] = useState<Adapters | null>(null)
  const [limits, setLimits] = useState<Limits | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [lastQuestion, setLastQuestion] = useState("")
  const [open, setOpen] = useState<{ mid: string; n: number } | null>(null)

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/documents", { cache: "no-store" })
      if (!res.ok) throw new Error(`the document list failed to load (HTTP ${res.status})`)
      const body = (await res.json()) as { documents: DocRow[]; adapters: Adapters; limits: Limits }
      setDocs(body.documents)
      setAdapters(body.adapters)
      setLimits(body.limits)
      setLoadError(null)
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "the document list failed to load")
    }
  }, [])

  useEffect(() => {
    // Initial load. The state updates land after the fetch resolves, not
    // during the effect body, which the rule cannot see through the call.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh()
  }, [refresh])

  const uploader = useUploader({
    adapter: httpAdapter,
    maxFiles: 5,
    maxSize: (limits?.maxUploadMB ?? 10) * 1024 * 1024,
    accept: [".pdf", ".md", ".txt", ".html", ".csv", ".json", ".docx"],
  })
  const { messages, sendMessage, status, error, clearError, regenerate } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  })
  const ask = (q: string) => {
    const text = q.trim()
    if (!text || status === "submitted" || status === "streaming") return
    setLastQuestion(text)
    clearError()
    sendMessage({ text })
  }
  const retry = () => {
    clearError()
    if (lastQuestion) sendMessage({ text: lastQuestion })
    else regenerate()
  }
  const removeDoc = async (name: string) => {
    setRemoving(name)
    try {
      const res = await fetch(`/api/documents?name=${encodeURIComponent(name)}`, { method: "DELETE" })
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string }
        setLoadError(body.error ?? `could not remove ${name}`)
      } else {
        setLoadError(null)
      }
      await refresh()
    } finally {
      setRemoving(null)
    }
  }
  const cite = (mid: string) => (n: number) =>
    setOpen((cur) => (cur && cur.mid === mid && cur.n === n ? null : { mid, n }))

  const ownDocs = useMemo(() => docs.filter((d) => d.session !== PUBLIC_SESSION), [docs])
  const samples = useMemo(() => docs.filter((d) => d.session === PUBLIC_SESSION), [docs])
  const chatError = readableError(error)
  const busy = status === "submitted" || status === "streaming"

  return (
    <div className="ak-shell">
      <div className="ak-first">
        <header className="ak-bar">
          <span className="ak-mark">Ask</span>
          <span className="ak-note">
            <span className="ak-note-full">Retrieval, rerank and citations you can open</span>
            <span className="ak-note-short">Cited answers</span>
          </span>
        </header>

        <section className="ak-hero">
          <h1 className="ak-title">Ask your documents.</h1>
          <p className="ak-sub">Every answer shows the passage it came from.</p>
        </section>

        <section className="ak-console" aria-label="Chat">
          <div className="ak-ctitle">
            <strong>
              {ownDocs.length === 0
                ? samples.length > 0
                  ? `Sample documents (${samples.length})`
                  : "No documents yet"
                : ownDocs.length === 1
                  ? ownDocs[0].name
                  : `${ownDocs.length} documents`}
            </strong>
            <span>{docs.length} in scope</span>
          </div>
          <div className="ak-cbody">
            <div className="ak-cmain">
              <div className="ak-scroll">
                <Conversation initial="instant" resize="instant">
                  <PinToBottom watch={`${open?.mid}:${open?.n}:${docs.length}:${messages.length}:${status}`} />
                  <ConversationContent data-slot="conversation-content">
                    {messages.length === 0 && docs.length === 0 && (
                      <ConversationEmptyState
                        title="Upload a document, then ask about it"
                        description="PDF, DOCX, Markdown, text, HTML, CSV or JSON. Answers quote the retrieved passage and cite the page it came from."
                      />
                    )}
                    {messages.length === 0 && docs.length > 0 && (
                      <ConversationEmptyState
                        title={samples.length > 0 && ownDocs.length === 0 ? "Ask the sample documents, or upload your own" : `Ask about ${ownDocs[0]?.name ?? docs[0].name}`}
                        description={`${docs.length} document${docs.length === 1 ? "" : "s"} indexed. Answers quote the retrieved passage and cite the page.`}
                      />
                    )}
                    {messages.map((m) => {
                      const cites = citationsOf(m)
                      const openCite = open?.mid === m.id ? cites.find((c) => c.n === open.n) : undefined
                      const failed = streamErrorOf(m)
                      return (
                        <Message key={m.id} from={m.role}>
                          <MessageContent>
                            {m.parts.map((p, i) =>
                              p.type === "text" ? (
                                m.role === "assistant" && /\[\d{1,2}\]/.test(p.text) ? (
                                  <Cited key={i} text={p.text} open={open?.mid === m.id ? open.n : null} onCite={cite(m.id)} />
                                ) : (
                                  <p key={i} className="ak-answer">{p.text}</p>
                                )
                              ) : null
                            )}
                            {failed && <p className="ak-err" role="status">{failed}</p>}
                            {openCite && (
                              <div className="ak-pass" role="region" aria-label={`Passage ${openCite.n}`}>
                                <div className="ak-passhead">
                                  <span>
                                    <strong>{openCite.document}</strong>
                                    {openCite.page != null ? `, page ${openCite.page}` : ""}
                                    {openCite.section ? `, ${openCite.section}` : ""}
                                  </span>
                                  <button type="button" className="ak-link" onClick={() => setOpen(null)}>Close</button>
                                </div>
                                <blockquote className="ak-quote">{openCite.quote}</blockquote>
                              </div>
                            )}
                          </MessageContent>
                        </Message>
                      )
                    })}
                    {status === "submitted" && (
                      <p className="ak-status" role="status" aria-live="polite">Retrieving passages and reranking them…</p>
                    )}
                  </ConversationContent>
                </Conversation>
              </div>
              <div className="ak-compose">
                {chatError && (
                  <div className="ak-err" role="alert">
                    <span>{chatError}</span>
                    <button type="button" className="ak-link" onClick={retry}>Try again</button>
                  </div>
                )}
                {loadError && (
                  <div className="ak-err" role="alert">
                    <span>{loadError}</span>
                    <button type="button" className="ak-link" onClick={() => void refresh()}>Reload</button>
                  </div>
                )}
                <Suggestions>
                  <div className="ak-ideas">
                    {ideas.map((s) => (
                      <Suggestion key={s} suggestion={s} onClick={ask} />
                    ))}
                  </div>
                </Suggestions>
                <ChatAttachments
                  data-slot="chat-attachments"
                  adapter={httpAdapter}
                  placeholder={docs.length === 0 ? "Attach a file, then ask about it" : "Ask about your documents, or attach a file"}
                  onSend={(m) => {
                    ask(m.text)
                    void refresh()
                  }}
                />
              </div>
            </div>
            <aside className="ak-cside">
              <FolderUpload
                uploader={uploader}
                name="Files"
                emptyLabel={docs.length > 0 ? `${docs.length} indexed` : "Empty"}
                title="Drop files into the folder"
                description={`PDF, DOCX, Markdown, text, HTML, CSV or JSON, up to ${limits?.maxUploadMB ?? 10} MB`}
                onSuccess={() => void refresh()}
              />
              <div>
                <h2 className="ak-h">Documents</h2>
                <ul className="ak-rail">
                  {docs.map((d) => (
                    <li key={`${d.session}:${d.name}`} className="ak-row">
                      <span className="ak-name">{d.name}</span>
                      <span className="ak-pill" data-state="in">{d.session === PUBLIC_SESSION ? "Sample" : "Indexed"}</span>
                      <span className="ak-meta">
                        {d.chunks} passages, {new Date(d.addedAt).toLocaleString([], { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" })}
                      </span>
                      {d.session !== PUBLIC_SESSION && (
                        <button
                          type="button"
                          className="ak-link ak-remove"
                          onClick={() => void removeDoc(d.name)}
                          disabled={removing === d.name}
                        >
                          {removing === d.name ? "Removing…" : "Remove"}
                        </button>
                      )}
                    </li>
                  ))}
                  {docs.length === 0 && (
                    <li className="ak-empty">Files you upload are parsed, chunked, embedded and indexed here. Your uploads stay in your own session and are not visible to other visitors.</li>
                  )}
                </ul>
              </div>
            </aside>
          </div>
        </section>
      </div>

      <section className="ak-proof">
        <div className="ak-proofitem">
          <strong>Yours alone</strong>
          <p>Uploads are scoped to your visitor session. Nobody else can search them, and you can remove them.</p>
        </div>
        <div className="ak-proofitem">
          <strong>Cited passages</strong>
          <p>Every answer opens the exact sentence it came from, with the page and the section.</p>
        </div>
        <div className="ak-proofitem">
          <strong>Open about the limits</strong>
          <p>
            {limits
              ? `This demo answers ${limits.chatsPerDay} questions a day in total and ${limits.chatPerMinute} a minute per visitor.`
              : "The demo runs on a shared daily budget so the API keys behind it cannot be drained."}
          </p>
        </div>
      </section>

      <footer className="ak-foot">
        {adapters
          ? `Adapters running: parse ${adapters.parser}; embed ${adapters.embedder}; store ${adapters.store}; rerank ${adapters.reranker}; generate ${adapters.generator}.`
          : busy
            ? "Working…"
            : "Loading adapter status."}
      </footer>
    </div>
  )
}
