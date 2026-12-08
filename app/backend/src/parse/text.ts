// Text extraction for the formats the local parser handles without any
// external service: Markdown and plain text pass through, HTML is reduced to
// its readable text, CSV/TSV/JSON are laid out as lines a chunker can split,
// and DOCX is read straight out of the OOXML zip. No dependencies.
import { inflateRawSync } from "node:zlib"

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”",
}

export function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    return ENTITIES[body.toLowerCase()] ?? whole
  })
}

export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|template|svg)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<\/(p|div|section|article|li|tr|h[1-6]|blockquote|pre|table|ul|ol)>/gi, "\n\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(td|th)>/gi, " | ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

export function tableToText(csv: string, delimiter = ","): string {
  // Rows stay readable as text: "column: value" pairs beat a wall of commas
  // for both the chunker and a reader of the cited passage.
  const lines = csv.split(/\r?\n/).filter((l) => l.trim())
  if (lines.length < 2) return lines.join("\n")
  const split = (line: string) => {
    const out: string[] = []
    let cur = ""
    let quoted = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') { cur += '"'; i++ } else quoted = !quoted
      } else if (ch === delimiter && !quoted) {
        out.push(cur.trim()); cur = ""
      } else cur += ch
    }
    out.push(cur.trim())
    return out
  }
  const header = split(lines[0])
  const rows = lines.slice(1).map((line) => {
    const cells = split(line)
    return header.map((h, i) => `${h || `column ${i + 1}`}: ${cells[i] ?? ""}`).join("; ")
  })
  return rows.join("\n")
}

export function jsonToText(raw: string): string {
  try {
    const value = JSON.parse(raw)
    const lines: string[] = []
    const walk = (node: unknown, path: string) => {
      if (node === null || typeof node !== "object") {
        lines.push(`${path || "value"}: ${String(node)}`)
        return
      }
      if (Array.isArray(node)) {
        node.forEach((item, i) => walk(item, `${path}[${i}]`))
        return
      }
      for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
        walk(child, path ? `${path}.${key}` : key)
      }
    }
    walk(value, "")
    return lines.join("\n")
  } catch {
    return raw
  }
}

// --- DOCX --------------------------------------------------------------------
// A .docx is a zip with word/document.xml inside. Read the zip's central
// directory, inflate that one entry, and turn paragraph/run markup into text.
function zipEntry(buf: Buffer, wantName: string): Buffer | null {
  let eocd = -1
  for (let i = buf.length - 22; i >= 0 && i > Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) return null
  const count = buf.readUInt16LE(eocd + 10)
  let off = buf.readUInt32LE(eocd + 16)
  for (let i = 0; i < count; i++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) return null
    const method = buf.readUInt16LE(off + 10)
    const compSize = buf.readUInt32LE(off + 20)
    const nameLen = buf.readUInt16LE(off + 28)
    const extraLen = buf.readUInt16LE(off + 30)
    const commentLen = buf.readUInt16LE(off + 32)
    const localOff = buf.readUInt32LE(off + 42)
    const name = buf.toString("utf8", off + 46, off + 46 + nameLen)
    if (name === wantName) {
      const localNameLen = buf.readUInt16LE(localOff + 26)
      const localExtraLen = buf.readUInt16LE(localOff + 28)
      const start = localOff + 30 + localNameLen + localExtraLen
      const data = buf.subarray(start, start + compSize)
      if (method === 0) return Buffer.from(data)
      if (method === 8) {
        try {
          return inflateRawSync(data)
        } catch {
          return null
        }
      }
      return null
    }
    off += 46 + nameLen + extraLen + commentLen
  }
  return null
}

export function docxToText(data: Uint8Array): string {
  const xml = zipEntry(Buffer.from(data), "word/document.xml")
  if (!xml) throw new Error("not a readable .docx (word/document.xml missing)")
  const body = xml.toString("utf8")
  return decodeEntities(
    body
      .replace(/<w:tab\b[^>]*\/>/g, "\t")
      .replace(/<w:br\b[^>]*\/>/g, "\n")
      .replace(/<\/w:p>/g, "\n\n")
      .replace(/<\/w:tr>/g, "\n")
      .replace(/<\/w:tc>/g, " | ")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}
