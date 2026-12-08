import { test } from "node:test"
import assert from "node:assert/strict"
import { localParser } from "../src/parse/local.ts"
import { docxToText, htmlToText, jsonToText, tableToText } from "../src/parse/text.ts"

// Build a minimal, valid zip with stored (uncompressed) entries so the DOCX
// path can be tested without shipping a binary fixture.
function storedZip(entries: { name: string; data: string }[]): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8")
    const data = Buffer.from(entry.data, "utf8")
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0) // local file header signature
    local.writeUInt16LE(20, 4) // version needed
    local.writeUInt16LE(0, 6) // flags
    local.writeUInt16LE(0, 8) // method: stored
    local.writeUInt16LE(0, 10) // mod time
    local.writeUInt16LE(0, 12) // mod date
    local.writeUInt32LE(0, 14) // crc32 (not checked by the reader)
    local.writeUInt32LE(data.length, 18) // compressed size
    local.writeUInt32LE(data.length, 22) // uncompressed size
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28) // extra length
    locals.push(local, name, data)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0) // central directory signature
    central.writeUInt16LE(20, 4) // version made by
    central.writeUInt16LE(20, 6) // version needed
    central.writeUInt16LE(0, 8) // flags
    central.writeUInt16LE(0, 10) // method: stored
    central.writeUInt16LE(0, 12) // mod time
    central.writeUInt16LE(0, 14) // mod date
    central.writeUInt32LE(0, 16) // crc32
    central.writeUInt32LE(data.length, 20) // compressed size
    central.writeUInt32LE(data.length, 24) // uncompressed size
    central.writeUInt16LE(name.length, 28)
    central.writeUInt16LE(0, 30) // extra length
    central.writeUInt16LE(0, 32) // comment length
    central.writeUInt16LE(0, 34) // disk number start
    central.writeUInt16LE(0, 36) // internal attributes
    central.writeUInt32LE(0, 38) // external attributes
    central.writeUInt32LE(offset, 42) // local header offset
    centrals.push(central, name)

    offset += 30 + name.length + data.length
  }
  const centralBuf = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, centralBuf, eocd])
}

const DOCX_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:r><w:t>1. Payment terms</w:t></w:r></w:p>
<w:p><w:r><w:t>Payment is due within thirty days of invoice.</w:t></w:r><w:r><w:tab/><w:t>Late payment accrues interest at five percent per month.</w:t></w:r></w:p>
<w:p><w:r><w:t>Questions go to accounts@harbour-foods.example.</w:t></w:r></w:p>
</w:body></w:document>`

test("docx text is read out of the zip", async () => {
  const zip = storedZip([
    { name: "[Content_Types].xml", data: "<Types/>" },
    { name: "word/document.xml", data: DOCX_XML },
  ])
  const parsed = await localParser.parse("terms.docx", new Uint8Array(zip))
  assert.equal(parsed.parser, "local-docx")
  assert.match(parsed.pages[0].text, /Payment is due within thirty days of invoice\./)
  assert.match(parsed.pages[0].text, /Late payment accrues interest/)
  // Paragraph breaks are preserved so the chunker can see block boundaries.
  assert.match(parsed.pages[0].text, /\n/)
})

test("a zip without word/document.xml fails with a clear message", async () => {
  const zip = storedZip([{ name: "notes.txt", data: "hello" }])
  await assert.rejects(localParser.parse("broken.docx", new Uint8Array(zip)), /could not read this \.docx/)
  assert.throws(() => docxToText(new Uint8Array(zip)), /word\/document\.xml missing/)
})

test("html is reduced to its readable text", async () => {
  const html = `<html><head><style>p{color:red}</style><script>alert(1)</script></head>
  <body><h1>Delivery policy</h1><p>Orders ship on Monday &amp; Thursday.</p><ul><li>Free over 500 EGP</li></ul></body></html>`
  const text = htmlToText(html)
  assert.doesNotMatch(text, /alert|color:red/)
  assert.match(text, /Orders ship on Monday & Thursday\./)
  assert.match(text, /Free over 500 EGP/)
})

test("csv rows become readable field lines", () => {
  const text = tableToText('name,price\n"crate, large",120\nsmall,80')
  assert.match(text, /name: crate, large; price: 120/)
  assert.match(text, /name: small; price: 80/)
})

test("json is flattened into path: value lines", () => {
  const text = jsonToText('{"invoice":{"total":120,"currency":"EGP"},"items":["crate","pallet"]}')
  assert.match(text, /invoice\.total: 120/)
  assert.match(text, /invoice\.currency: EGP/)
  assert.match(text, /items\[1\]: pallet/)
  // Invalid JSON falls back to the raw text rather than throwing.
  assert.equal(jsonToText("not json"), "not json")
})

test("each supported extension routes to its parser", async () => {
  const cases: [string, string, string][] = [
    ["a.md", "# Title\n\nSome body text about delivery.", "local-text"],
    ["a.html", "<p>Body text about delivery.</p>", "local-html"],
    ["a.csv", "col,val\nx,1", "local-csv"],
    ["a.tsv", "col\tval\nx\t1", "local-tsv"],
    ["a.json", '{"a":1}', "local-json-text"],
  ]
  for (const [name, body, parser] of cases) {
    const parsed = await localParser.parse(name, new TextEncoder().encode(body))
    assert.equal(parsed.parser, parser, name)
    assert.ok(parsed.pages[0].text.length > 0, name)
  }
  await assert.rejects(localParser.parse("a.exe", new Uint8Array([1, 2, 3])), /unsupported file type/)
})
