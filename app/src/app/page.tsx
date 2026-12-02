"use client"

import { Fragment, useCallback, useEffect, useState } from "react"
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

type DocRow = { name: string; chunks: number; addedAt: string; parser: string }
type Citation = { n: number; document: string; page: number | null; section: string | null; quote: string; score: number }
type Adapters = Record<string, string>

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

function Cited({ text, open, onCite }: { text: string; open: number | null; onCite: (n: number) => void }) {
  return (
    <p className="ak-answer">
      {text.split(/(\[\d\])/g).map((part, i) => {
        const m = part.match(/^\[(\d)\]$/)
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
  const [open, setOpen] = useState<{ mid: string; n: number } | null>(null)
  const refresh = useCallback(async () => {
    const res = await fetch("/api/documents")
    if (!res.ok) return
    const body = (await res.json()) as { documents: DocRow[]; adapters: Adapters }
    setDocs(body.documents)
    setAdapters(body.adapters)
  }, [])
  useEffect(() => {
    void refresh()
  }, [refresh])
  const uploader = useUploader({ adapter: httpAdapter, maxFiles: 5, maxSize: 10 * 1024 * 1024, accept: [".pdf", ".md", ".txt"] })
  const { messages, sendMessage } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  })
  const ask = (q: string) => q.trim() && sendMessage({ text: q })
  const cite = (mid: string) => (n: number) =>
    setOpen((cur) => (cur && cur.mid === mid && cur.n === n ? null : { mid, n }))

  return (
    <div className="ak-shell">
      <div className="ak-first">
      <header className="ak-bar">
        <span className="ak-mark">Ask</span>
      </header>

      <section className="ak-hero">
        <h1 className="ak-title">Ask your documents.</h1>
        <p className="ak-sub">Every answer shows the passage it came from.</p>
      </section>

      <section className="ak-console" aria-label="Chat">
        <div className="ak-ctitle">
          <strong>{docs.length === 0 ? "No documents yet" : docs.length === 1 ? docs[0].name : `${docs.length} documents`}</strong>
          <span>{docs.length} in scope</span>
        </div>
        <div className="ak-cbody">
          <div className="ak-cmain">
            <div className="ak-scroll">
              <Conversation initial="instant" resize="instant">
                <PinToBottom watch={`${open?.mid}:${open?.n}:${docs.length}:${messages.length}`} />
                <ConversationContent data-slot="conversation-content">
                  {messages.length === 0 && docs.length === 0 && (
                    <ConversationEmptyState
                      title="Upload a document, then ask about it"
                      description="Answers quote the retrieved passages and cite the page they came from."
                    />
                  )}
                  {messages.length === 0 && docs.length > 0 && (
                    <ConversationEmptyState
                      title={`Ask about ${docs[0].name}`}
                      description={`${docs.length} document${docs.length === 1 ? "" : "s"} indexed. Answers quote the retrieved passages and cite the page.`}
                    />
                  )}
                  {messages.map((m) => {
                    const cites = citationsOf(m)
                    const openCite = open?.mid === m.id ? cites.find((c) => c.n === open.n) : undefined
                    return (
                      <Message key={m.id} from={m.role}>
                        <MessageContent>
                          {m.parts.map((p, i) =>
                            p.type === "text" ? (
                              m.role === "assistant" && /\[\d\]/.test(p.text) ? (
                                <Cited key={i} text={p.text} open={open?.mid === m.id ? open.n : null} onCite={cite(m.id)} />
                              ) : (
                                <p key={i} className="ak-answer">{p.text}</p>
                              )
                            ) : null
                          )}
                          {openCite && (
                            <div className="ak-pass" role="region" aria-label={`Passage ${openCite.n}`}>
                              <div className="ak-passhead">
                                <span>
                                  <strong>{openCite.document}</strong>
                                  {openCite.page != null ? `, page ${openCite.page}` : ""}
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
                </ConversationContent>
              </Conversation>
            </div>
            <div className="ak-compose">
              <Suggestions>
                <div className="ak-ideas">
                  {ideas.map((s) => (
                    <Suggestion key={s} suggestion={s} onClick={ask} />
                  ))}
                </div>
              </Suggestions>
              <ChatAttachments data-slot="chat-attachments" adapter={httpAdapter} placeholder="Ask about your documents, or attach a file" onSend={(m) => { ask(m.text); void refresh() }} />
            </div>
          </div>
          <aside className="ak-cside">
            <FolderUpload uploader={uploader} name="Files" emptyLabel={docs.length > 0 ? `${docs.length} indexed` : "Empty"} title="Drop files into the folder" description="PDF, Markdown or text, up to 10 MB" onSuccess={() => void refresh()} />
            <div>
              <h2 className="ak-h">Documents</h2>
              <ul className="ak-rail">
                {docs.map((d) => (
                  <li key={d.name} className="ak-row">
                    <span className="ak-name">{d.name}</span>
                    <span className="ak-pill" data-state="in">Indexed</span>
                    <span className="ak-meta">{d.chunks} passages, {new Date(d.addedAt).toLocaleString([], { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" })}</span>
                  </li>
                ))}
                {docs.length === 0 && <li className="ak-empty">Files you upload are parsed, chunked, embedded and indexed here.</li>}
              </ul>
            </div>
          </aside>
        </div>
      </section>
      </div>

      <section className="ak-proof">
        <div className="ak-proofitem">
          <strong>Your own storage</strong>
          <p>Files land in your S3 or R2 bucket through UploadCN adapters; vectors live in pgvector.</p>
        </div>
        <div className="ak-proofitem">
          <strong>Cited passages</strong>
          <p>Every answer links the exact retrieved passage, with the page it came from.</p>
        </div>
        <div className="ak-proofitem">
          <strong>Visible uploads</strong>
          <p>Progress, failure and success on every file, as it happens.</p>
        </div>
      </section>

      <footer className="ak-foot">
        {adapters
          ? `Adapters running: parse ${adapters.parser}; embed ${adapters.embedder}; store ${adapters.store}; rerank ${adapters.reranker}; generate ${adapters.generator}.`
          : "Loading adapter status."}
      </footer>
    </div>
  )
}
