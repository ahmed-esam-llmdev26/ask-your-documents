// Minimal text-PDF extractor for the local fallback path. Handles simple
// digital PDFs (FlateDecode or plain streams, Tj/TJ text operators). It does
// NOT OCR: image-only or scanned pages yield no text and the caller flags the
// file as needing the Docling adapter. Page numbers are approximated by
// stream order (one content stream per page in simple PDFs).
import { inflateSync } from "node:zlib"

function extractTextOps(content: string): string {
  const out: string[] = []
  // (text) Tj  and  [(a) -10 (b)] TJ
  const tj = /\((?:\\.|[^\\)])*\)\s*Tj/g
  const tjArr = /\[((?:\((?:\\.|[^\\)])*\)|[^\]])*)\]\s*TJ/g
  const unesc = (s: string) =>
    s.replace(/\\([nrtbf()\\]|\d{1,3})/g, (_, c) => {
      const map: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "(": "(", ")": ")", "\\": "\\" }
      return map[c] ?? String.fromCharCode(parseInt(c, 8))
    })
  let m: RegExpExecArray | null
  while ((m = tj.exec(content))) out.push(unesc(m[0].slice(1, m[0].lastIndexOf(")"))))
  while ((m = tjArr.exec(content))) {
    const inner = m[1]
    const parts = [...inner.matchAll(/\((?:\\.|[^\\)])*\)/g)].map((x) => unesc(x[0].slice(1, -1)))
    out.push(parts.join(""))
  }
  return out.join(" ").replace(/\s+/g, " ").trim()
}

export function extractPdfPages(data: Uint8Array): { page: number; text: string }[] {
  const buf = Buffer.from(data)
  const pages: { page: number; text: string }[] = []
  const streamRe = /stream\r?\n/g
  let m: RegExpExecArray | null
  let page = 0
  while ((m = streamRe.exec(buf.toString("latin1")))) {
    const start = m.index + m[0].length
    const end = buf.indexOf(Buffer.from("endstream"), start)
    if (end < 0) break
    let raw = buf.subarray(start, end)
    if (raw[raw.length - 1] === 0x0a) raw = raw.subarray(0, raw.length - 1)
    let content: string
    try {
      content = inflateSync(raw).toString("latin1")
    } catch {
      content = raw.toString("latin1")
    }
    if (!/Tj|TJ/.test(content)) continue
    const text = extractTextOps(content)
    if (text) pages.push({ page: ++page, text })
  }
  return pages
}
