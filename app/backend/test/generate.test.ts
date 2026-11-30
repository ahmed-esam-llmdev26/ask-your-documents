import { test } from "node:test"
import assert from "node:assert/strict"
import { localGenerator } from "../src/generate/local.ts"

test("extractive answer uses whole sentences, no fragments", async () => {
  const chunks = [
    { id: "a#0", docName: "agreement.pdf", page: 2, section: null, index: 0, score: 0.9,
      text: "4. Term and termination This agreement runs for twenty-four months from the signing date. After the first twelve months, either party may end this agreement by giving sixty days written notice to the other party." },
    { id: "a#1", docName: "agreement.pdf", page: 3, section: null, index: 1, score: 0.8,
      text: "r the remaining months, invoiced within thirty days of termination." },
  ]
  let out = ""
  const answer = await localGenerator.streamAnswer("end the agreement early?", chunks, (d) => { out += d })
  assert.equal(answer, out.trimEnd())
  assert.doesNotMatch(answer, /Term and termination This/)
  assert.doesNotMatch(answer, /\br the remaining/)
  assert.match(answer, /sixty days written notice to the other party\. \[1\]/)
})

test("headings are stripped from quoted sentences", async () => {
  const chunks = [
    { id: "a#0", docName: "d.pdf", page: 1, section: null, index: 0, score: 0.9,
      text: "3. Minimum orders\n\nThe Buyer commits to a minimum order of two hundred crates per month.\n\n5. Liability\n\nNeither party is liable for delays caused by events beyond its reasonable control." },
  ]
  const answer = await localGenerator.streamAnswer("minimum order commitment?", chunks, () => {})
  assert.match(answer, /The Buyer commits to a minimum order/)
  assert.doesNotMatch(answer, /Minimum orders The Buyer/)
})
