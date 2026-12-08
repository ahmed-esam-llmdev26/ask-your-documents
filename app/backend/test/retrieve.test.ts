import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chunkDocument } from "../src/chunk.ts"
import { localEmbedder } from "../src/embed/local.ts"
import { createLocalStore } from "../src/store/local.ts"
import { localReranker } from "../src/rerank/local.ts"
import { PUBLIC_SESSION } from "../src/sessions.ts"

test("retrieval finds the passage that answers the question", async () => {
  const store = createLocalStore(join(mkdtempSync(join(tmpdir(), "rag-")), "store.json"))
  const pages = [
    { page: 1, text: "The supplier delivers fresh produce twice a week.\n\nDelivery windows are Monday and Thursday mornings." },
    { page: 6, text: "After the first twelve months, either party may end this agreement by giving sixty days written notice to the other party." },
    { page: 7, text: "If the buyer ends the agreement before month twelve, the buyer pays the minimum order commitment for the remaining months." },
  ]
  const chunks = chunkDocument({ name: "agreement.pdf", parser: "test", pages })
  const embeddings = await localEmbedder.embed(chunks.map((c) => c.text))
  chunks.forEach((c, i) => (c.embedding = embeddings[i]))
  await store.upsert(PUBLIC_SESSION, "agreement.pdf", chunks)

  const [q] = await localEmbedder.embed(["How much notice to end the agreement?"])
  const candidates = await store.query([PUBLIC_SESSION], q, 3)
  const ranked = await localReranker.rerank("How much notice to end the agreement?", candidates, 1)
  assert.equal(ranked[0].page, 6)
  assert.match(ranked[0].text, /sixty days written notice/)

  const [q2] = await localEmbedder.embed(["When are deliveries?"])
  const ranked2 = await localReranker.rerank("When are deliveries?", await store.query([PUBLIC_SESSION], q2, 3), 1)
  assert.equal(ranked2[0].page, 1)
})
