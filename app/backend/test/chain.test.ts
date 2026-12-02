import { test } from "node:test"
import assert from "node:assert/strict"
import { chainEmbedder, type EmbedProvider } from "../src/embed/chain.ts"
import { chainReranker } from "../src/rerank/cohere.ts"
import { chainGenerator } from "../src/generate/chain.ts"
import { localEmbedder } from "../src/embed/local.ts"
import { localReranker } from "../src/rerank/local.ts"
import { localGenerator } from "../src/generate/local.ts"
import type { Chunk, Generator } from "../src/types.ts"

const fake = (name: string, dim: number, fail = false): EmbedProvider => ({
  name,
  dim,
  async embed(texts) {
    if (fail) throw new Error(`${name} down`)
    return texts.map(() => Array(dim).fill(0.5))
  },
})

test("embed chain falls through a failing provider and reports who served", async () => {
  const e = chainEmbedder([fake("a/dead", 8, true), fake("b/live", 4)], localEmbedder)
  const out = await e.embed(["hello"])
  assert.equal(out[0].length, 4)
  assert.match(e.name, /b\/live/)
})

test("embed chain uses the local fallback when every provider fails", async () => {
  const e = chainEmbedder([fake("a/dead", 8, true), fake("b/dead", 4, true)], localEmbedder)
  const out = await e.embed(["hello"])
  assert.equal(out[0].length, localEmbedder.dim)
  assert.match(e.name, /local fallback/)
})

const chunk = (text: string): Chunk & { score: number } => ({ id: text, docName: "d", page: 1, section: null, index: 0, text, score: 0 })

test("rerank chain falls back to the local scorer", async () => {
  const dead = { name: "dead", rerank: async () => { throw new Error("down") } }
  const r = chainReranker([dead, localReranker])
  const out = await r.rerank("payment terms", [chunk("payment terms apply"), chunk("unrelated")], 1)
  assert.equal(out.length, 1)
  assert.match(r.name, /local/)
})

test("generate chain falls back before any token is written", async () => {
  const dead: Generator = { name: "dead", streamAnswer: async () => { throw new Error("down") } }
  const g = chainGenerator([dead, localGenerator])
  const answer = await g.streamAnswer("notice period?", [chunk("Either party may end this agreement by giving sixty days written notice.")], () => {})
  assert.match(answer, /sixty days/)
  assert.match(g.name, /local/)
})

test("generate chain does not restart after a mid-stream failure", async () => {
  const half: Generator = {
    name: "half",
    streamAnswer: async (_q, _c, write) => {
      await write("partial ")
      throw new Error("died mid-stream")
    },
  }
  const g = chainGenerator([half, localGenerator])
  await assert.rejects(g.streamAnswer("q", [chunk("text")], () => {}), /mid-stream/)
})
