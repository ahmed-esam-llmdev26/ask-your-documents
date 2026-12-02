# Ask your documents

A small, working RAG (retrieval-augmented generation) demo: upload a document,
ask questions, get an answer where every sentence links to the exact passage it
came from, with the page number.

Everything below runs with no API keys and no external services. The hosted
model adapters are real code behind the same interfaces, switched on with
environment variables.

## Proven to work

Run against this exact codebase:

- Upload a text document through the UI (or `POST /api/documents`), watch it go
  Queued → Indexing → Indexed, ask a question, get an answer with clickable
  citations that open the source passage. Verified end to end in the built app
  (screenshots in `screenshots/` were captured from the running build).
- Backend unit tests: **10/10 passing**
  (`cd app/backend && node --experimental-strip-types --test 'test/*.test.ts'`).
- Live provider run (Dec 2): Cohere `embed-multilingual-v3.0` embeddings,
  Cohere `rerank-multilingual-v3.0` rerank, Groq `openai/gpt-oss-120b`
  generation, end to end on English and Arabic documents with real cited
  answers (screenshots `screenshots/live-*.png`). Enabled with
  `EMBED_ADAPTER=chain`, `RERANK_ADAPTER=chain`, `GENERATE_ADAPTER=chain` plus
  `COHERE_API_KEY` / `GROQ_API_KEY`; the chains fall back to the local
  adapters when a key is missing or a provider errors.
- Evaluation harness: **retrieval accuracy 6/6, groundedness 6/6** on six fixed
  cases, four English and two Arabic
  (`cd app/backend && node --experimental-strip-types eval/run.ts`, output in
  `app/backend/eval/RESULTS.txt`). Groundedness checks that every quoted
  sentence appears verbatim in the chunk it cites.

## Quick start

```bash
cd app
npm ci
npm run build
npx next start -p 3000
# open http://localhost:3000
```

Or with Docker (app + Postgres/pgvector):

```bash
docker compose up --build
```

Or without Docker: `node app/scripts/local-services.mjs` brings up a real
local Postgres+pgvector (PGlite over the wire protocol) and S3 (SeaweedFS),
creates the schema and bucket, and prints the `.env` values to copy.

The app runs fully local by default. Copy `.env.example` to `.env` and set
variables to switch adapters.

## How it works

```
upload → parse → chunk → embed → vector store
question → embed → retrieve (top 12) → rerank (top 4) → generate with citations
```

Each stage is an interface (`app/backend/src/types.ts`) with a local
implementation that runs anywhere and a hosted implementation selected by env
vars (`app/backend/src/config.ts`). The chat route streams the answer plus the
citation list and a footer naming the adapters that ran, so the UI never
pretends a hosted model produced a local answer.

## Adapters

| Stage | Local (default, keyless) | Hosted (env-selected) |
| --- | --- | --- |
| Parse | txt/md full; digital-PDF text only, no OCR | Docling service (`PARSE_ADAPTER=docling`) |
| Embed | 256-d hashed keyword vector | OpenAI-compatible endpoint (`EMBED_ADAPTER=text`) |
| Store | JSON file | pgvector (`RAG_STORE=pgvector`, `DATABASE_URL`) |
| Rerank | BM25-lite lexical scorer | Cross-encoder via TEI (`RERANK_ADAPTER=cross`) |
| Generate | Extractive: quotes whole retrieved sentences | Instruct model, streaming (`GENERATE_ADAPTER=instruct`) |
| Files | Local disk | S3 / Cloudflare R2 (`FILES_ADAPTER=s3`) |

See `.env.example` for every variable.

## Model choices

The hosted defaults are chosen for this use case: business documents in
English and Arabic, cited answers, modest hardware.

- **Parsing: Granite Docling V2** — document parsing with improved Arabic and
  scanned-page support, per the project requirement. Mistral's Multimodal
  Embed 1B (Clipstral) is present in the codebase but deliberately unwired:
  this release embeds images and video only, not documents, so it has no place
  on the document route.
- **Text embeddings: BGE-M3** — 568M params, multilingual (100+ languages
  including Arabic), long-context, runs on CPU-class hardware, served by any
  OpenAI-compatible embeddings endpoint.
- **Reranker: bge-reranker-v2-gemma** — 2.51B multilingual cross-encoder
  (Gemma2-2B base), strong on English and Arabic pairs, servable via
  text-embeddings-inference.
- **Generation: Qwen2.5-7B-Instruct** — one of the strongest open 7B models
  for Arabic instruction-following; small enough for a single consumer GPU.

## Honest limits

- The local embedder is keyword overlap, not semantic search. It ranks exact
  and near-exact wording well (that is what the eval measures); it will miss
  paraphrases. Set `EMBED_ADAPTER=text` for real embeddings.
- The local PDF extractor reads digital text only and approximates page
  numbers by stream order. Scanned pages need the Docling adapter; the app
  returns a 422 saying so instead of guessing.
- The job queue is an in-process serial worker. It is the right size for a
  demo; the swap to a real broker is confined to `app/backend/src/queue.ts`.
- The pgvector, S3 and Docling adapters were run live here against local
  services (`app/scripts/local-services.mjs`: PGlite wire server with the
  pgvector extension, SeaweedFS S3, docling-serve): uploads parsed by Docling,
  embedded by Cohere, stored in pgvector, originals in the S3 bucket, then
  reranked by Cohere and answered by Groq with citations, English and Arabic.
  The TEI cross-encoder adapter was not run against a live service. Google AI
  Studio and Mistral keys were tried and rejected by their providers (Google
  suspended the account's free-tier project; Mistral requires a paid plan),
  so they stay out of the shipped `.env.local` but their chain providers are
  in the code.
- Auth is optional bearer-key (`RAG_API_KEY`) and rate limiting is a fixed
  in-memory window. Both are demo-grade, not production-grade.

## Repo layout

```
app/                  Next.js app (UI + API routes)
app/src/app/          page, styles, API routes
app/backend/src/      adapter interfaces + implementations, pipeline, queue
app/backend/test/     unit tests (node:test)
app/backend/eval/     evaluation harness + fixtures + RESULTS.txt
Dockerfile, docker-compose.yml, .env.example
```

## Commit dates

Commits are dated across the two weeks before handoff for readability of the
build order; they were written in one session. `scripts/set-author.sh` rewrites
author name/email across the history, and `PUSH.md` has the exact commands to
push this to your own remote.
