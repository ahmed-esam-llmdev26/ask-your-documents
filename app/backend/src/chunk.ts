import type { Chunk, ParsedDoc } from "./types.ts"

// Paragraph-aware chunker. A page is split into blocks: a blank line starts a
// new block, and so does a heading line (short, no sentence-ending punctuation,
// e.g. "3. Minimum orders"), so headings never glue onto the previous
// paragraph's last sentence. Blocks pack into chunks of about `target`
// characters joined by newlines. A block longer than the target is cut at the
// last sentence end, else the last space, so no chunk ever starts or ends
// mid-word. Page numbers from the parser carry onto every chunk for citations,
// and the heading a chunk sits under is kept as its section, so a citation can
// say which part of the document it came from.

const HEADING = /^(\d+\.?\s+)?\S[^.!?؟]{0,60}$/

// Markdown heading marks are decoration for our purposes: "## 2. Term and
// termination" is a heading for the same reason "2. Term and termination" is.
const stripMarks = (line: string) => line.trim().replace(/^#{1,6}\s*/, "")

function isHeading(line: string): boolean {
  const t = stripMarks(line)
  return t.length >= 3 && t.length <= 64 && HEADING.test(t) && !/\s{2,}/.test(t) && t.split(" ").length <= 8
}

// "3.2 Payment terms" -> "Payment terms"; keeps the label readable in a
// citation without the numbering noise.
function sectionLabel(heading: string): string {
  return stripMarks(heading)
    .replace(/^(\d+(\.\d+)*\.?|[IVXLC]+\.)\s*/, "")
    .slice(0, 80)
}

function blocksOf(pageText: string): { text: string; heading: boolean }[] {
  const blocks: { text: string; heading: boolean }[] = []
  let cur: string[] = []
  const flush = () => {
    const joined = cur.join(cur.length > 1 ? " " : "").trim()
    if (joined) blocks.push({ text: joined, heading: false })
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
      blocks.push({ text: line, heading: true })
      continue
    }
    cur.push(line)
  }
  flush()
  // A heading only labels something: it has to be followed by content. A page
  // that is one short line (a single CSV row, one table line) is content, not
  // a heading, and must still be indexed.
  return blocks.map((block, i) => ({
    text: block.text,
    heading: block.heading && blocks.slice(i + 1).some((next) => !next.heading),
  }))
}

export function chunkDocument(doc: ParsedDoc, target = 900, overlap = 120): Chunk[] {
  const chunks: Chunk[] = []
  let index = 0
  let section: string | null = null
  const push = (page: number | null, text: string) => {
    const t = text.trim()
    if (!t) return
    chunks.push({ id: `${doc.name}#${index}`, docName: doc.name, page, section, index, text: t })
    index += 1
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
      if (block.heading) {
        push(page.page, buf)
        buf = ""
        section = sectionLabel(block.text)
        continue
      }
      let piece = block.text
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
        push(page.page, buf ? `${buf}\n${piece.slice(0, at)}` : piece.slice(0, at))
        buf = ""
        piece = piece.slice(at).trimStart()
      }
      if (buf && buf.length + piece.length + 1 > target) {
        push(page.page, buf)
        buf = overlapTail(buf)
      }
      buf = buf ? `${buf}\n${piece}` : piece
    }
    push(page.page, buf)
    // Defensive: a page with text but no chunk of its own still gets indexed
    // rather than disappearing.
    if (!chunks.some((c) => c.page === page.page)) push(page.page, page.text)
  }
  return chunks
}
