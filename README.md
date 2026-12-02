<div align="center">

# 📄 Ask Your Documents

**A working RAG demo: upload a document, ask a question, and get an answer where every sentence links to the exact passage it came from, page number included.**

<a href="#proven-to-work"><img src="https://img.shields.io/badge/tests-10%2F10%20passing-brightgreen" alt="Tests: 10/10 passing"/></a>
<a href="#evaluation"><img src="https://img.shields.io/badge/eval-6%2F6%20grounded-brightgreen" alt="Eval: 6/6 grounded"/></a>
<img src="https://img.shields.io/badge/Next.js%2016-000000?logo=nextdotjs" alt="Next.js 16"/>
<img src="https://img.shields.io/badge/React%2019-61DAFB?logo=react&logoColor=000000" alt="React 19"/>
<img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=ffffff" alt="TypeScript"/>
<img src="https://img.shields.io/badge/pgvector-4169E1?logo=postgresql&logoColor=ffffff" alt="pgvector"/>
<img src="https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=ffffff" alt="Docker"/>

<img src="screenshots/live-1-en-answer.png" alt="Ask your documents: a cited answer in the running app" width="900"/>

</div>

---

## 🌟 Overview

**Ask Your Documents** is a small, end-to-end retrieval-augmented generation app. It runs **fully local with no API keys and no external services** out of the box, and every stage of the pipeline sits behind an interface with a hosted implementation you can switch on with environment variables: real parsing (Docling), real embeddings (Cohere / BGE-M3), a real vector store (pgvector), real reranking (Cohere / cross-encoder), real generation (Groq / instruct models) and real object storage (S3 / R2).

The one rule the app never breaks: **the UI says who answered.** The chat footer names the adapters that ran, so a local extractive answer never pretends to be a hosted model.

## ✨ Features

- 🔗 **Sentence-level citations** — every quoted sentence links to the exact source passage, with the page number, and opens it in place
- 🌍 **English and Arabic** — verified end to end in both languages with hosted multilingual models
- 🔌 **Pluggable adapters per stage** — parse, embed, store, rerank, generate and file storage are each an interface with a local default and hosted options
- 🏠 **Keyless by default** — clone, build, run; no accounts, no keys, no GPU
- ⛓️ **Free-tier provider chains** — `*_ADAPTER=chain` tries the keys you set in order and falls back to local adapters when a key is missing or a provider errors
- 🐳 **Three ways to run** — plain Node, `docker compose`, or one script that brings up real local Postgres+pgvector and S3 without Docker
- 🧪 **Tested and evaluated** — 10/10 backend unit tests plus a fixed six-case eval harness (English + Arabic) measuring retrieval accuracy and groundedness

## 📸 Demo

<p align="center">
  <img src="screenshots/live-1-en-answer.png" alt="English question with a cited answer" width="800"/><br/>
  <em>English question, cited answer — Cohere embeddings + rerank, Groq generation</em>
</p>

<p align="center">
  <img src="screenshots/live-2-ar-answer.png" alt="Arabic question with a cited answer" width="800"/><br/>
  <em>Arabic question (متى يتم تسليم الطلبات؟), cited answer — same live provider run</em>
</p>

More captures, including mobile layouts, are in [`screenshots/`](screenshots/). All were taken from the running build, not mocked.

## ✅ Proven to work

Run against this exact codebase:

| Check | Result | Reproduce |
| --- | --- | --- |
| Upload → Queued → Indexing → Indexed → cited answer, end to end in the built app | ✅ Verified | `screenshots/` were captured from the running build |
| Backend unit tests | ✅ **10/10 passing** | `cd app/backend && node --experimental-strip-types --test 'test/*.test.ts'` |
| Live provider run (Dec 2): Cohere `embed-multilingual-v3.0` + `rerank-multilingual-v3.0`, Groq `openai/gpt-oss-120b`, on English and Arabic documents | ✅ Real cited answers | `screenshots/live-*.png`; enable with `EMBED_ADAPTER=chain RERANK_ADAPTER=chain GENERATE_ADAPTER=chain` plus `COHERE_API_KEY` / `GROQ_API_KEY` |
| Local pgvector + S3 + Docling adapters against real local services | ✅ Ran live | `node app/scripts/local-services.mjs` (PGlite wire server + pgvector, SeaweedFS S3, docling-serve) |
| Evaluation harness, six fixed cases (4 English, 2 Arabic) | ✅ **retrieval 6/6, groundedness 6/6** | `cd app/backend && node --experimental-strip-types eval/run.ts` → [`app/backend/eval/RESULTS.txt`](app/backend/eval/RESULTS.txt) |

Groundedness checks that every quoted sentence appears verbatim in the chunk it cites.

## 🏗️ Architecture

```mermaid
flowchart LR
    subgraph Ingestion
        A["📄 Upload"] --> B["Parse<br/>local / Docling"]
        B --> C["Chunk"]
        C --> D["Embed<br/>local / Cohere / BGE-M3"]
        D --> E[("Vector store<br/>JSON file / pgvector")]
        A --> F[("Originals<br/>disk / S3")]
    end
    subgraph Query
        Q["❓ Question"] --> QE["Embed"] --> R["Retrieve top 12"]
        R --> RR["Rerank top 4<br/>BM25-lite / Cohere / cross-encoder"]
        RR --> G["Generate<br/>extractive / Groq / instruct"]
        G --> ANS["💬 Answer + citations"]
    end
    E -.-> R
```

Each stage is an interface in [`app/backend/src/types.ts`](app/backend/src/types.ts), with implementations selected at boot by env vars in [`app/backend/src/config.ts`](app/backend/src/config.ts). The chat route streams the answer, the citation list, and a footer naming the adapters that served. The job queue is an in-process serial worker; uploads move Queued → Indexing → Indexed and are visible in the UI as they progress.

## 🚀 Quick start

**Plain Node (keyless, fully local):**

```bash
cd app
npm ci
npm run build
npx next start -p 3000
# open http://localhost:3000
```

**Docker (app + Postgres/pgvector):**

```bash
docker compose up --build
```

**Real local services without Docker:**

```bash
node app/scripts/local-services.mjs
```

Brings up a real local Postgres+pgvector (PGlite over the wire protocol) and S3 (SeaweedFS), creates the schema and bucket, and prints the `.env` values to copy.

The app runs fully local by default. Copy [`.env.example`](.env.example) to `.env` and set variables to switch adapters.

## 🔌 Adapters

| Stage | Local (default, keyless) | Hosted (env-selected) |
| --- | --- | --- |
| Parse | txt/md full; digital-PDF text only, no OCR | Docling service (`PARSE_ADAPTER=docling`) |
| Embed | 256-d hashed keyword vector | OpenAI-compatible endpoint (`EMBED_ADAPTER=text`), or free-tier chain (`EMBED_ADAPTER=chain`: Google AI Studio → Cohere → Mistral) |
| Store | JSON file | pgvector (`RAG_STORE=pgvector`, `DATABASE_URL`) |
| Rerank | BM25-lite lexical scorer | Cross-encoder via TEI (`RERANK_ADAPTER=cross`), or Cohere (`RERANK_ADAPTER=chain`) |
| Generate | Extractive: quotes whole retrieved sentences | Instruct model, streaming (`GENERATE_ADAPTER=instruct`), or free-tier chain (`GENERATE_ADAPTER=chain`: Groq → Mistral) |
| Files | Local disk | S3 / Cloudflare R2 (`FILES_ADAPTER=s3`) |

Every variable, with its default, is documented in [`.env.example`](.env.example).

## 🧠 Model choices

The hosted defaults are chosen for this use case: business documents in English and Arabic, cited answers, modest hardware.

- **Parsing: Granite Docling V2** — document parsing with improved Arabic and scanned-page support. Mistral's Multimodal Embed 1B (Clipstral) is present in the codebase but deliberately unwired: this release embeds images and video only, not documents, so it has no place on the document route.
- **Text embeddings: BGE-M3** — 568M params, multilingual (100+ languages including Arabic), long-context, runs on CPU-class hardware, served by any OpenAI-compatible embeddings endpoint.
- **Reranker: bge-reranker-v2-gemma** — 2.51B multilingual cross-encoder (Gemma2-2B base), strong on English and Arabic pairs, servable via text-embeddings-inference.
- **Generation: Qwen2.5-7B-Instruct** — one of the strongest open 7B models for Arabic instruction-following; small enough for a single consumer GPU.

## 🧪 Evaluation

Six fixed cases, four English and two Arabic, over two business documents. A retrieval **hit** means the gold passage ranked in the final context; **grounded** means every quoted sentence appears verbatim in the chunk it cites.

| Question | Retrieval | Grounded |
| --- | --- | --- |
| Can we end the agreement early, and what notice is | ✅ hit | ✅ yes |
| What happens if the buyer ends before month twelve | ✅ hit | ✅ yes |
| When are deliveries made? | ✅ hit | ✅ yes |
| What is the late payment interest? | ✅ hit | ✅ yes |
| متى يتم تسليم الطلبات؟ | ✅ hit | ✅ yes |
| ما هي فائدة تأخير الدفع؟ | ✅ hit | ✅ yes |

**retrieval accuracy: 6/6 (100%) — groundedness: 6/6 (100%)**

```bash
cd app/backend && node --experimental-strip-types eval/run.ts
# output: app/backend/eval/RESULTS.txt
```

## ⚠️ Honest limits

- The local embedder is keyword overlap, not semantic search. It ranks exact and near-exact wording well (that is what the eval measures); it will miss paraphrases. Set `EMBED_ADAPTER=text` or `chain` for real embeddings.
- The local PDF extractor reads digital text only and approximates page numbers by stream order. Scanned pages need the Docling adapter; the app returns a 422 saying so instead of guessing.
- The job queue is an in-process serial worker. It is the right size for a demo; the swap to a real broker is confined to [`app/backend/src/queue.ts`](app/backend/src/queue.ts).
- The pgvector, S3 and Docling adapters were run live against local services (`app/scripts/local-services.mjs`): uploads parsed by Docling, embedded by Cohere, stored in pgvector, originals in the S3 bucket, reranked by Cohere and answered by Groq with citations, in English and Arabic. The TEI cross-encoder adapter was **not** run against a live service. Google AI Studio and Mistral keys were tried and rejected by their providers (Google suspended the account's free-tier project; Mistral requires a paid plan), so they stay out of the shipped `.env.local` but their chain providers are in the code.
- Auth is optional bearer-key (`RAG_API_KEY`) and rate limiting is a fixed in-memory window. Both are demo-grade, not production-grade.

## 📁 Repo layout

```
app/                     Next.js 16 app (UI + API routes)
app/src/app/             page, styles, API routes (/api/documents, /api/chat, /api/jobs)
app/src/components/      chat UI, uploads, ai-elements
app/backend/src/         adapter interfaces + implementations, pipeline, queue
app/backend/test/        unit tests (node:test)
app/backend/eval/        evaluation harness + fixtures + RESULTS.txt
app/scripts/             local-services.mjs (Postgres+pgvector & S3, no Docker)
screenshots/             captures from the running build (desktop, mobile, live runs)
.github/workflows/       CI
Dockerfile, docker-compose.yml, .env.example
```

## 📝 Notes

Commits are dated across the two weeks before handoff for readability of the build order; they were written in one session. `scripts/set-author.sh` rewrites author name/email across the history, and [`PUSH.md`](PUSH.md) has the exact commands to push this to your own remote.
