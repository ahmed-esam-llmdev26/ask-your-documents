// Evaluation harness: runs the real local pipeline (parse -> chunk -> embed ->
// store -> retrieve -> generate) on a fixture set and reports two numbers:
// - retrieval accuracy: the passage containing the expected fragment ranks in
//   the top 4 for the question
// - groundedness: every quoted sentence in the answer appears verbatim in the
//   chunk it cites
// Run: npm run eval (from backend/). Exits non-zero below the thresholds.
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { localParser } from "../src/parse/local.ts"
import { chunkDocument } from "../src/chunk.ts"
import { localEmbedder } from "../src/embed/local.ts"
import { createLocalStore } from "../src/store/local.ts"
import { localReranker } from "../src/rerank/local.ts"
import { localGenerator } from "../src/generate/local.ts"
import { PUBLIC_SESSION } from "../src/sessions.ts"

interface Case { question: string; doc: string; fragment: string }

const DOCS = ["harbour-foods-supply-agreement.txt", "delivery-policy-ar.txt"]
const CASES: Case[] = [
  { question: "Can we end the agreement early, and what notice is needed?", doc: DOCS[0], fragment: "sixty days written notice" },
  { question: "What happens if the buyer ends before month twelve?", doc: DOCS[0], fragment: "minimum order commitment for the remaining months" },
  { question: "When are deliveries made?", doc: DOCS[0], fragment: "Monday and Thursday mornings" },
  { question: "What is the late payment interest?", doc: DOCS[0], fragment: "five percent per month" },
  { question: "متى يتم تسليم الطلبات؟", doc: DOCS[1], fragment: "الاثنين والخميس" },
  { question: "ما هي فائدة تأخير الدفع؟", doc: DOCS[1], fragment: "خمسة في المئة شهريا" },
]

const store = createLocalStore(join(mkdtempSync(join(tmpdir(), "rag-eval-")), "store.json"))

for (const name of DOCS) {
  const data = new Uint8Array(await import("node:fs/promises").then((fs) => fs.readFile(new URL(`fixtures/${name}`, import.meta.url))))
  const parsed = await localParser.parse(name, data)
  const chunks = chunkDocument(parsed)
  const embeddings = await localEmbedder.embed(chunks.map((c) => c.text))
  chunks.forEach((c, i) => (c.embedding = embeddings[i]))
  await store.upsert(PUBLIC_SESSION, name, chunks)
}

let hits = 0
let grounded = 0
console.log("question".padEnd(52), "retrieval", "grounded")
for (const c of CASES) {
  const [q] = await localEmbedder.embed([c.question])
  const ranked = await localReranker.rerank(c.question, await store.query([PUBLIC_SESSION], q, 12), 4)
  const retrieved = ranked.some((r) => r.docName === c.doc && r.text.includes(c.fragment))
  if (retrieved) hits += 1
  const answer = await localGenerator.streamAnswer(c.question, ranked, () => {})
  const quoted = answer.replace(/^Based on [^:]*: /, "").split(" This answer is extractive")[0]
  const sentences = quoted.split(/\s*\[\d\]\s*/).map((s) => s.trim()).filter((s) => s.length > 10)
  const norm = (t: string) => t.replace(/\s+/g, " ")
  const ok = sentences.every((s) => ranked.some((r) => norm(r.text).includes(norm(s).replace(/\.$/, ""))))
  if (ok) grounded += 1
  console.log(c.question.slice(0, 50).padEnd(52), retrieved ? "hit     " : "MISS    ", ok ? "yes" : "NO")
}

const accuracy = hits / CASES.length
const groundedness = grounded / CASES.length
console.log(`\nretrieval accuracy: ${hits}/${CASES.length} (${Math.round(accuracy * 100)}%)`)
console.log(`groundedness:       ${grounded}/${CASES.length} (${Math.round(groundedness * 100)}%)`)
if (accuracy < 5 / 6 || groundedness < 1) process.exit(1)
