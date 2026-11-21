import type { Chunk, ParsedDoc } from "./types.ts"

// Paragraph-aware chunker. A page is split into blocks: a blank line starts a
// new block, and so does a heading line (short, no sentence-ending punctuation,
// e.g. "3. Minimum orders"), so headings never glue onto the previous
// paragraph's last sentence. Blocks pack into chunks of about `target`
// characters joined by newlines. A block longer than the target is cut at the
// last sentence end, else the last space, so no chunk ever starts or ends
// mid-word. Page numbers from the parser carry onto every chunk for citations.

const HEADING = /^(\d+\.?\s+)?\S[^.!?؟]{0,60}$/

function isHeading(line: string): boolean {
  const t = line.trim()
  return t.length >= 3 && t.length <= 64 && HEADING.test(t) && !/\s{2,}/.test(t) && (t.split(" ").length <= 8)
}

function blocksOf(pageText: string): string[] {
  const blocks: string[] = []
  let cur: string[] = []
  const flush = () => {
    const joined = cur.join(cur.length > 1 ? " " : "").trim()
    if (joined) blocks.push(joined)
    cur = []
  }
  for (const raw of pageText.split("\n")) {
    const line = raw.trim()
    if (!line) {
      flush()
      continue
    }
    if (isHeading(line)) {
      flush()
      blocks.push(line)
      continue
    }
    cur.push(line)
  }
  flush()
  return blocks
}

export function chunkDocument(doc: ParsedDoc, target = 900, overlap = 120): Chunk[] {
  const chunks: Chunk[] = []
  let index = 0
  const push = (docName: string, page: number, text: string) => {
    const t = text.trim()
    if (!t) return
    chunks.push({ id: `${docName}#${index}`, docName, page, section: null, index: index++, text: t })
  }
  // Tail of the previous chunk, re-aligned to a word boundary.
  const overlapTail = (text: string) => {
    if (text.length <= overlap) return text
    let tail = text.slice(-overlap)
    const sp = tail.indexOf(" ")
    if (sp > 0) tail = tail.slice(sp + 1)
    return tail
  }
  for (const page of doc.pages) {
    let buf = ""
    for (const block of blocksOf(page.text)) {
      let piece = block
      // Cut an oversized block at sentence end, else last space.
      while (piece.length > target) {
        let at = -1
        const zone = piece.slice(0, target)
        const m = zone.match(/[.!?؟]["'”)]?\s/g)
        if (m) {
          let pos = 0
          for (const hit of m) {
            const i = piece.indexOf(hit, pos)
            if (i >= 0 && i + hit.length <= target) at = i + hit.length
            pos = i + hit.length
          }
        }
        if (at < target / 2) {
          const sp = piece.lastIndexOf(" ", target)
          at = sp > target / 2 ? sp + 1 : target
        }
        push(doc.name, page.page, buf ? `${buf}\n${piece.slice(0, at)}` : piece.slice(0, at))
        buf = ""
        piece = piece.slice(at).trimStart()
      }
      if (buf && buf.length + piece.length + 1 > target) {
        push(doc.name, page.page, buf)
        buf = overlapTail(buf)
      }
      buf = buf ? `${buf}\n${piece}` : piece
    }
    push(doc.name, page.page, buf)
  }
  return chunks
}
