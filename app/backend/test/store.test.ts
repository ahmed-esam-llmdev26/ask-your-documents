import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chunkDocument } from "../src/chunk.ts"
import { localEmbedder } from "../src/embed/local.ts"
import { createLocalStore } from "../src/store/local.ts"
import { PUBLIC_SESSION } from "../src/sessions.ts"

async function seed(store: ReturnType<typeof createLocalStore>, session: string, docName: string, text: string) {
  const chunks = chunkDocument({ name: docName, parser: "test", pages: [{ page: null, text }] })
  const embeddings = await localEmbedder.embed(chunks.map((c) => c.text))
  chunks.forEach((c, i) => (c.embedding = embeddings[i]))
  await store.upsert(session, docName, chunks)
}

test("one visitor's documents are invisible to another", async () => {
  const store = createLocalStore(join(mkdtempSync(join(tmpdir(), "rag-")), "store.json"))
  await seed(store, "s_aaaa", "private-a.txt", "The alpha contract runs for twelve months with a renewal option.")
  await seed(store, "s_bbbb", "private-b.txt", "The beta contract runs for twenty-four months with no renewal option.")
  await seed(store, PUBLIC_SESSION, "sample.txt", "The sample contract runs for six months.")

  const [q] = await localEmbedder.embed(["contract runs months"])
  const forA = await store.query(["s_aaaa", PUBLIC_SESSION], q, 10)
  const namesA = new Set(forA.map((c) => c.docName))
  assert.equal(namesA.has("private-a.txt"), true)
  assert.equal(namesA.has("sample.txt"), true)
  assert.equal(namesA.has("private-b.txt"), false)

  const listA = await store.list(["s_aaaa", PUBLIC_SESSION])
  assert.deepEqual(listA.map((d) => d.name).sort(), ["private-a.txt", "sample.txt"])
})

test("removing a document only touches the caller's session", async () => {
  const store = createLocalStore(join(mkdtempSync(join(tmpdir(), "rag-")), "store.json"))
  await seed(store, "s_aaaa", "same-name.txt", "Alpha text about delivery windows on Monday.")
  await seed(store, "s_bbbb", "same-name.txt", "Beta text about delivery windows on Thursday.")

  assert.equal(await store.remove("s_aaaa", "same-name.txt"), true)
  assert.equal(await store.remove("s_aaaa", "same-name.txt"), false)

  const [q] = await localEmbedder.embed(["delivery windows"])
  const remaining = await store.query(["s_aaaa", "s_bbbb"], q, 10)
  assert.deepEqual(remaining.map((c) => c.docName), ["same-name.txt"])
  assert.match(remaining[0].text, /Thursday/)
})

test("re-uploading a document replaces its chunks instead of duplicating them", async () => {
  const store = createLocalStore(join(mkdtempSync(join(tmpdir(), "rag-")), "store.json"))
  await seed(store, "s_aaaa", "doc.txt", "First version of the text about payment terms.")
  await seed(store, "s_aaaa", "doc.txt", "Second version of the text about payment terms and interest.")
  const docs = await store.list(["s_aaaa"])
  assert.equal(docs.length, 1)
  assert.equal(docs[0].chunks, 1)
  const [q] = await localEmbedder.embed(["payment"])
  const rows = await store.query(["s_aaaa"], q, 5)
  assert.equal(rows.length, 1)
  assert.match(rows[0].text, /Second version/)
})
