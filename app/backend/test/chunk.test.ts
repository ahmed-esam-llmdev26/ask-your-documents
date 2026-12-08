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

test("chunks carry the heading they sit under", () => {
  const doc = {
    name: "policy.md",
    parser: "test",
    pages: [
      { page: null, text: "1. Delivery windows\n\nOrders are delivered on Monday and Thursday mornings.\n\n2. Returns\n\nReturns are accepted within seven days." },
    ],
  }
  const chunks = chunkDocument(doc, 200, 40)
  const delivery = chunks.find((c) => /Monday and Thursday/.test(c.text))
  const returns = chunks.find((c) => /seven days/.test(c.text))
  assert.equal(delivery?.section, "Delivery windows")
  assert.equal(returns?.section, "Returns")
})

test("markdown headings become section labels without their marks or numbering", () => {
  const doc = {
    name: "policy.md",
    parser: "test",
    pages: [
      { page: null, text: "# Delivery policy\n\n## 2. Delivery windows\n\nOrders are delivered on Monday and Thursday mornings." },
    ],
  }
  const chunks = chunkDocument(doc, 200, 40)
  const delivery = chunks.find((c) => /Monday and Thursday/.test(c.text))
  assert.equal(delivery?.section, "Delivery windows")
  assert.doesNotMatch(delivery?.text ?? "", /##/)
})

test("a page that is one short content line is still indexed", () => {
  // CSV rows look like headings to a line-length heuristic; they are content.
  const doc = {
    name: "expenses.csv",
    parser: "test",
    pages: [{ page: null, text: "category: Travel; amount: 1200; month: October\ncategory: Software; amount: 300; month: October" }],
  }
  const chunks = chunkDocument(doc)
  assert.equal(chunks.length, 1)
  assert.match(chunks[0].text, /Software/)
})
