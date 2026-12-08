import { test } from "node:test"
import assert from "node:assert/strict"
import { bestPassage } from "../src/citations.ts"
import { sentenceSpans, sentencesOf } from "../src/sentences.ts"
import { buildRetrievalQuery } from "../src/chat.ts"

const CHUNK = {
  text:
    "4. Term and termination This agreement runs for twenty-four months from the signing date. " +
    "After the first twelve months, either party may end this agreement by giving sixty days written notice to the other party. " +
    "Invoices are issued monthly and paid within thirty days.",
}

test("the cited passage is the sentence that answers the question, not the whole chunk", () => {
  const quote = bestPassage(CHUNK, "How much notice do we need to end the agreement?")
  assert.match(quote, /sixty days written notice/)
  assert.equal(CHUNK.text.includes(quote), true, "quote must be a verbatim slice of the chunk")
  assert.equal(quote.length < CHUNK.text.length, true)
})

test("the cited passage stays verbatim for Arabic text", () => {
  const text = "مواعيد التسليم. يتم تسليم الطلبات يومي الاثنين والخميس. رسوم التوصيل عشرون جنيها للطلب الواحد."
  const quote = bestPassage({ text }, "متى يتم التسليم؟")
  assert.match(quote, /الاثنين والخميس/)
  assert.equal(text.includes(quote), true)
})

test("sentence spans keep exact offsets", () => {
  const text = "First sentence here. Second sentence here!\n\nThird one."
  for (const span of sentenceSpans(text)) {
    assert.equal(text.slice(span.start, span.end), span.text)
  }
})

test("heading lines are not offered as sentences", () => {
  assert.deepEqual(sentencesOf("5. Liability\n\nThe Buyer pays within thirty days of invoice."), [
    "The Buyer pays within thirty days of invoice.",
  ])
})

test("a short follow-up borrows the previous question for retrieval", () => {
  const history = [
    { role: "user" as const, text: "What does the contract say about ending it early?" },
    { role: "assistant" as const, text: "It needs sixty days notice [1]." },
  ]
  assert.equal(
    buildRetrievalQuery("and the notice period?", history),
    "What does the contract say about ending it early? and the notice period?",
  )
  // A full question stands on its own.
  assert.equal(buildRetrievalQuery("What is the payment term for invoices?", history), "What is the payment term for invoices?")
})
