import { extname } from "node:path"
import { UnsupportedError, type ParsedDoc, type Parser } from "../types.ts"
import { extractPdfPages } from "./pdf-text.ts"
import { docxToText, htmlToText, jsonToText, tableToText } from "./text.ts"

// Local fallback parser: plain text, Markdown, HTML, CSV/TSV, JSON and DOCX in
// full; digital text PDFs through a minimal extractor. Scanned/image PDFs are
// flagged unsupported because they need OCR, which is the Docling adapter's
// job.
export const localParser: Parser = {
  name: "local (txt, md, html, csv, json, docx; digital PDF text only, no OCR)",
  async parse(fileName, data): Promise<ParsedDoc> {
    const ext = extname(fileName).toLowerCase()
    const decode = () => new TextDecoder("utf-8").decode(data)
    if (ext === ".txt" || ext === ".md" || ext === ".markdown") {
      return { name: fileName, pages: [{ page: null, text: decode() }], parser: "local-text" }
    }
    if (ext === ".html" || ext === ".htm") {
      return { name: fileName, pages: [{ page: null, text: htmlToText(decode()) }], parser: "local-html" }
    }
    if (ext === ".csv") {
      return { name: fileName, pages: [{ page: null, text: tableToText(decode()) }], parser: "local-csv" }
    }
    if (ext === ".tsv") {
      return { name: fileName, pages: [{ page: null, text: tableToText(decode(), "\t") }], parser: "local-tsv" }
    }
    if (ext === ".json") {
      return { name: fileName, pages: [{ page: null, text: jsonToText(decode()) }], parser: "local-json-text" }
    }
    if (ext === ".docx") {
      try {
        return { name: fileName, pages: [{ page: null, text: docxToText(data) }], parser: "local-docx" }
      } catch (e) {
        throw new UnsupportedError(`${fileName}: could not read this .docx (${e instanceof Error ? e.message : "unreadable"}).`)
      }
    }
    if (ext === ".pdf") {
      const pages = extractPdfPages(data)
      if (pages.length === 0) {
        throw new UnsupportedError(
          `${fileName}: no extractable text. This looks like a scanned or image PDF, which needs OCR. Configure the Docling adapter (PARSE_ADAPTER=docling, DOCLING_URL) to parse it.`,
        )
      }
      return { name: fileName, pages, parser: "local-pdf-text (no OCR)" }
    }
    throw new UnsupportedError(`${fileName}: unsupported file type for the local parser.`)
  },
}
