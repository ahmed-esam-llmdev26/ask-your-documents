import { test } from "node:test"
import assert from "node:assert/strict"
import { chunkDocument } from "../src/chunk.ts"

test("chunks carry their page numbers", () => {
  const doc = {
    name: "contract.pdf",
    parser: "test",
    pages: [
      { page: 1, text: "Payment is due within thirty days of invoice.\n\nLate payment accrues interest at 5% per month." },
      { page: 2, text: "Either party may end this agreement with sixty days written notice." },
    ],
  }
  const chunks = chunkDocument(doc)
  assert.equal(chunks.length >= 2, true)
  assert.equal(chunks[0].page, 1)
  assert.equal(chunks[chunks.length - 1].page, 2)
  assert.match(chunks.map((c) => c.text).join(" "), /sixty days written notice/)
})

test("long paragraphs are split with overlap", () => {
  const long = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} about delivery schedules and penalties.`).join(" ")
  const chunks = chunkDocument({ name: "long.txt", parser: "test", pages: [{ page: null, text: long }] }, 300, 50)
  assert.equal(chunks.length > 1, true)
  for (const c of chunks) assert.equal(c.text.length <= 400, true)
})
