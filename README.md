# Ask Your Documents

![Tests](https://img.shields.io/badge/tests-32%2F32%20passing-brightgreen)
![Eval](https://img.shields.io/badge/eval-6%2F6%20grounded-brightgreen)
![Next.js](https://img.shields.io/badge/Next.js%2016-000000?logo=nextdotjs)
![React](https://img.shields.io/badge/React%2019-61DAFB?logo=react&logoColor=000000)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=ffffff)
![pgvector](https://img.shields.io/badge/pgvector-4169E1?logo=postgresql&logoColor=ffffff)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=ffffff)

**Live demo:** https://ask-your-documents.onrender.com. It runs on a free instance that sleeps when idle, so open it once yourself before sharing the link. The first visit can be slow to wake, and a reload is the fix if it hangs.

A small RAG app I built to learn the whole pipeline end to end. You upload a document, ask a question, and the answer quotes the sentence it came from. Each quote opens with the page and the section it sits in.

![A cited answer in the running app](screenshots/live-1-en-answer.png)

It works with English and Arabic. Out of the box it needs no API keys and no external services. If you set a few environment variables, each stage can switch to a hosted model instead.

One rule I kept: the UI always says which adapters produced the answer. A local extractive answer never pretends to come from a hosted model.

## What it does

- **Upload**: PDF, DOCX, Markdown, text, HTML, CSV, TSV and JSON. Parsing, chunking and embedding happen in a background job, and the file shows Queued, Indexing, Indexed in the rail.
- **Ask**: the question is embedded, the top 12 chunks are retrieved, a reranker keeps 4, and the answer cites them as `[1]`, `[2]`.
- **Read the evidence**: clicking a citation opens the exact passage, with the document name, page and section.
- **Follow up**: the last turns of the conversation go with the question, so "and the notice period?" resolves against the previous answer.
- **Keep it yours**: every visitor gets a session cookie. Uploads live in that session, are invisible to other visitors, and can be deleted from the rail. Two sample documents ship with the app so a new visitor can ask something immediately.
- **Stay bounded**: a per-visitor rate limit and a global daily cap protect the API keys behind a public deployment. Both are reported in the UI footer and in `/api/health`.

## Quick start

Plain Node, no keys:

```bash
cd app
npm ci
npm run build
npm start
```

Then open http://localhost:3000. The first request indexes the two sample documents in `app/samples/`.

With Docker (app plus Postgres/pgvector):

```bash
docker compose up --build
```

To get real local Postgres+pgvector and S3 without Docker:

```bash
node app/scripts/local-services.mjs
```

It starts both, creates the schema and bucket, and prints the `.env` values to copy. To switch adapters, copy [`.env.example`](.env.example) to `.env`. Every variable is listed there with its default.

## How it works

Upload: parse the file, split it into chunks that carry their page and section, embed them, store the vectors, keep the original.

Question: embed it, pull the top 12 chunks, rerank down to 4, pick the sentence inside each chunk that answers the question, then generate an answer that cites them.

```mermaid
flowchart LR
  U[Upload] --> P[Parser]
  P --> C[Chunker<br/>page + section]
  C --> E[Embedder]
  E --> S[(Vector store)]
  Q[Question] --> QE[Embedder]
  QE --> R[Top 12 by vector]
  S --> R
  R --> RR[Reranker]
  RR --> PS[Passage picker]
  PS --> G[Generator]
  G --> A[Streamed answer<br/>+ citations]
```

Every stage is an interface in [`app/backend/src/types.ts`](app/backend/src/types.ts). The implementation is chosen at startup from env vars in [`app/backend/src/config.ts`](app/backend/src/config.ts). `/api/health` reports which ones are live.

| Route | What it does |
| --- | --- |
| `POST /api/documents` | Validate an upload, queue indexing, return a job id |
| `GET /api/documents` | Documents in this session plus the samples, adapters, limits |
| `DELETE /api/documents?name=` | Remove one of your own documents |
| `GET /api/jobs?id=` | Indexing status for a job you created |
| `POST /api/chat` | Stream an answer with citations |
| `GET /api/health` | Adapters, limits, queue depth, config warnings |

## Adapters

| Stage | Local default | Hosted option |
| --- | --- | --- |
| Parse | txt, md, html, csv, tsv, json, docx; digital PDF text only, no OCR | Docling service (`PARSE_ADAPTER=docling`) |
| Embed | 256-d hashed keyword vector | OpenAI-compatible endpoint (`EMBED_ADAPTER=text`), or a free-tier chain (`EMBED_ADAPTER=chain`: Google AI Studio, Cohere, Mistral) |
| Store | JSON file | pgvector (`RAG_STORE=pgvector`, `DATABASE_URL`, `PGVECTOR_DIM`) |
| Rerank | BM25-lite scorer | Cross-encoder via TEI (`RERANK_ADAPTER=cross`), or Cohere (`RERANK_ADAPTER=chain`) |
| Generate | Extractive: quotes whole retrieved sentences | Instruct model (`GENERATE_ADAPTER=instruct`), or a chain (`GENERATE_ADAPTER=chain`: Groq, NVIDIA, Mistral) |
| Files | Local disk, one folder per session | S3 or Cloudflare R2 (`FILES_ADAPTER=s3`) |

With `*_ADAPTER=chain`, the app tries the keys you set in order and falls back to the local adapter if a key is missing or a provider errors. Once a provider has served, the chain refuses providers with a different embedding dimension instead of mixing vectors that cannot be compared.

## Model choices

These are the hosted defaults I picked for English and Arabic business documents on modest hardware.

- **Embeddings**: `cohere/embed-multilingual-v3.0` (1024d) or `google/gemini-embedding-001` (3072d). Both handle Arabic. Re-index when you change embedder: vectors from different models are not comparable.
- **Rerank**: `rerank-multilingual-v3.0`.
- **Generation**: `openai/gpt-oss-120b` on Groq, then `z-ai/glm-5.3-flash` on NVIDIA, then `mistral-small-latest`.
- **Local fallbacks**: hashed bag-of-words vectors, BM25-lite reranking, and an extractive generator that quotes whole sentences. They rank keyword overlap, not meaning, which is why the demo says so on the page.

## Public demo limits

A public deployment spends someone's API quota, so the app guards itself:

| Guard | Default | Env var |
| --- | --- | --- |
| Questions per visitor per minute | 12 | `RATE_LIMIT_CHAT_PER_MIN` |
| Uploads per visitor per minute | 6 | `RATE_LIMIT_UPLOAD_PER_MIN` |
| Questions per day, all visitors | 300 | `DAILY_CHAT_CAP` |
| Uploads per day, all visitors | 40 | `DAILY_UPLOAD_CAP` |
| Upload size | 10 MB | constant in `app/backend/src/limits.ts` |
| Documents per visitor | 5 | constant in `app/backend/src/limits.ts` |

The daily counter is written to disk (`RAG_LIMITS_FILE`), so restarting the process does not hand out a fresh budget. Keys are read from the host environment only: `.env` is gitignored, and `.env.example` lists names with empty values.

## Deploying

The image is a normal Node server, so anything that runs a container works:

```bash
docker build -t ask-your-documents .
docker run -p 3000:3000 ask-your-documents
```

Set `PORT` if the host assigns one. On Hugging Face Spaces, `deploy/huggingface/Dockerfile` clones this repository and builds it, and the Space's README sets `app_port: 7860`. Any host with a persistent disk keeps the store; without one, uploads reset when the container restarts and the samples are re-indexed on the next request.

The live demo runs on Render's free web service (no card, 0.1 CPU, spins down after 15 idle minutes, no persistent disk). A free instance keeps the JSON store and the daily counter in the container, so a restart clears uploads and re-indexes the samples on the next request. A sleeping instance does not always wake on the first request, which is why it is worth opening the link once before you share it.

To keep a deployment cheap and safe: leave the adapters local (no keys, no bill), or set one provider key plus the daily caps above.

## What I actually tested

| Check | Result | How to repeat it |
| --- | --- | --- |
| Backend unit tests | 32 of 32 pass | `cd app && npm test` |
| Typecheck and lint | Clean, no errors | `cd app && npm run typecheck && npm run lint` |
| Eval of 6 fixed questions (4 English, 2 Arabic) | 6 of 6 retrieved, 6 of 6 grounded | `cd app && npm run eval`, output in [`app/backend/eval/RESULTS.txt`](app/backend/eval/RESULTS.txt) |
| Live run on Dec 2: Cohere `embed-multilingual-v3.0` and `rerank-multilingual-v3.0`, Groq `openai/gpt-oss-120b`, one English and one Arabic document | Cited answers in both languages | Screenshots in `screenshots/live-*.png` |
| Local pgvector, S3 and Docling adapters against real local services | Ran live | `node app/scripts/local-services.mjs` |
| Docker build | Builds and serves the app | `docker build -t ayd .` then `docker run -p 3000:3000 ayd` |

"Grounded" here means every quoted sentence appears word for word in the chunk it cites. Six questions is a small set, so read it as a sanity check, not a benchmark.

## Project layout

```
app/
  src/app/            Next.js routes and the chat screen
  src/components/     UI, including the AI Elements and UploadCN blocks
  src/lib/            Upload adapter and the session cookie helper
  backend/src/        The pipeline: parse, chunk, embed, store, rerank, generate
  backend/test/       Unit tests (node:test)
  backend/eval/       Eval harness and fixtures
  samples/            Two sample documents, indexed on first request
deploy/huggingface/   Space wrapper: Dockerfile that clones and builds this repo
```

## Limits of the current build

- No OCR without the Docling adapter: a scanned PDF is rejected with a message that says so.
- The local embedder is lexical, not semantic. Ask it about a synonym and it will miss.
- The indexing queue lives in the process, so a restart drops jobs that had not finished.
- There are no accounts. A visitor's session is a cookie, not a login, so clearing cookies loses their documents.
- The public demo stores uploads on the container's disk. On a host without a persistent volume, a restart clears them.
