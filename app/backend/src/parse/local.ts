import { UnsupportedError, type ParsedDoc, type Parser } from "../types.ts"
import { extractPdfPages } from "./pdf-text.ts"

// Local fallback parser: plain text / Markdown fully supported; digital text
// PDFs via a minimal extractor; scanned/image PDFs are flagged unsupported
// (they need the Docling adapter, which does OCR and reports improved Arabic).
export const localParser: Parser = {
  name: "local (txt/md full, digital PDF text only, no OCR)",
  async parse(fileName, data): Promise<ParsedDoc> {
    const lower = fileName.toLowerCase()
    if (lower.endsWith(".txt") || lower.endsWith(".md")) {
      const text = new TextDecoder().decode(data)
      return { name: fileName, pages: [{ page: null, text }], parser: "local-text" }
    }
    if (lower.endsWith(".pdf")) {
      const pages = extractPdfPages(data)
      if (pages.length === 0) {
        throw new UnsupportedError(
          `${fileName}: no extractable text. This looks like a scanned or image PDF, which needs OCR. Configure the Docling adapter (PARSE_ADAPTER=docling, DOCLING_URL) to parse it.`,
        )
      }
      return { name: fileName, pages, parser: "local-pdf-text (no OCR)" }
    }
    throw new UnsupportedError(`${fileName}: unsupported file type for the local parser. Docling covers more formats.`)
  },
}
