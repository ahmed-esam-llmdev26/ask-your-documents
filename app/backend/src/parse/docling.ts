import type { ParsedDoc, Parser } from "../types.ts"

// Real adapter: IBM Granite Docling V2 (structured document extraction, OCR,
// improved Arabic). Expects a Docling Serve endpoint (DOCLING_URL), e.g. the
// docling-serve container. Not used in the no-keys demo.
// Model: https://huggingface.co/ibm-granite/granite-docling-v2-2b
export function createDoclingParser(baseUrl: string): Parser {
  return {
    name: `docling (${baseUrl})`,
    async parse(fileName, data): Promise<ParsedDoc> {
      const form = new FormData()
      const bytes = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
      form.append("files", new Blob([bytes]), fileName)
      const res = await fetch(`${baseUrl}/v1/convert/file`, { method: "POST", body: form })
      if (!res.ok) throw new Error(`docling: HTTP ${res.status}`)
      const json = (await res.json()) as { document?: { md_content?: string } }
      const md = json.document?.md_content ?? ""
      return { name: fileName, pages: [{ page: null, text: md }], parser: "docling-v2" }
    },
  }
}
