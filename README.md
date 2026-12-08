# Ask Your Documents

![Tests](https://img.shields.io/badge/tests-10%2F10%20passing-brightgreen)
![Eval](https://img.shields.io/badge/eval-6%2F6%20grounded-brightgreen)
![Next.js](https://img.shields.io/badge/Next.js%2016-000000?logo=nextdotjs)
![React](https://img.shields.io/badge/React%2019-61DAFB?logo=react&logoColor=000000)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=ffffff)
![pgvector](https://img.shields.io/badge/pgvector-4169E1?logo=postgresql&logoColor=ffffff)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=ffffff)

A small RAG app I built to learn the whole pipeline end to end. You upload a document, ask a question, and the answer quotes sentences from it. Each quoted sentence links back to the passage it came from, with the page number.

![A cited answer in the running app](screenshots/live-1-en-answer.png)

It works with English and Arabic. Out of the box it needs no API keys and no external services. If you set a few environment variables, each stage can switch to a hosted model instead.

One rule I kept: the UI always says which adapters produced the answer. A local extractive answer never pretends to come from a hosted model.

## What I actually tested

| Check | Result | How to repeat it |
| --- | --- | --- |
| Backend unit tests | 10 of 10 pass | `cd app/backend && node --experimental-strip-types --test 'test/*.test.ts'` |
| Live run on Dec 2: Cohere `embed-multilingual-v3.0` and `rerank-multilingual-v3.0`, Groq `openai/gpt-oss-120b`, one English and one Arabic document | Cited answers in both languages | Screenshots in `screenshots/live-*.png` |
| Local pgvector, S3 and Docling adapters against real local services | Ran live | `node app/scripts/local-services.mjs` |
| Eval of 6 fixed questions (4 English, 2 Arabic) | 6 of 6 retrieved, 6 of 6 grounded | `cd app/backend && node --experimental-strip-types eval/run.ts`, output in [`app/backend/eval/RESULTS.txt`](app/backend/eval/RESULTS.txt) |

"Grounded" here means every quoted sentence appears word for word in the chunk it cites. Six questions is a small set, so read it as a sanity check, not a benchmark.

## Quick start

Plain Node, no keys:

```bash
cd app
npm ci
npm run build
npx next start -p 3000
```

Then open http://localhost:3000.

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

Upload: parse the file, split it into chunks, embed them, store the vectors. The original file is kept on disk or in S3.

Question: embed it, pull the top 12 chunks, rerank down to 4, then generate an answer that quotes sentences from those chunks.

Every stage is an interface in [`app/backend/src/types.ts`](app/backend/src/types.ts). The implementation is chosen at startup from env vars in [`app/backend/src/config.ts`](app/backend/src/config.ts). The chat route streams the answer, the citations and a footer naming the adapters that ran. The job queue is a simple in-process worker, and uploads go Queued, Indexing, Indexed in the UI.

## Adapters

| Stage | Local default | Hosted option |
| --- | --- | --- |
| Parse | txt and md; digital PDF text only, no OCR | Docling service (`PARSE_ADAPTER=docling`) |
| Embed | 256-d hashed keyword vector | OpenAI-compatible endpoint (`EMBED_ADAPTER=text`), or a free-tier chain (`EMBED_ADAPTER=chain`: Google AI Studio, Cohere, Mistral) |
| Store | JSON file | pgvector (`RAG_STORE=pgvector`, `DATABASE_URL`) |
| Rerank | BM25-lite scorer | Cross-encoder via TEI (`RERANK_ADAPTER=cross`), or Cohere (`RERANK_ADAPTER=chain`) |
| Generate | Extractive: quotes whole retrieved sentences | Instruct model (`GENERATE_ADAPTER=instruct`), or a chain (`GENERATE_ADAPTER=chain`: Groq, NVIDIA, Mistral) |
| Files | Local disk | S3 or Cloudflare R2 (`FILES_ADAPTER=s3`) |

With `*_ADAPTER=chain`, the app tries the keys you set in order and falls back to the local adapter if a key is missing or a provider errors.

## Model choices

These are the hosted defaults I picked for English and Arabic business documents on modest hardware.

- Parsing: Granite Docling V2, which handles Arabic and scanned pages better. Mistral's Clipstral embedder is in the code but not wired in, because it embeds images and video, not documents.
- Embeddings: BGE-M3. It is multilingual, handles long input and runs on a CPU.
- Reranker: bge-reranker-v2-gemma, a multilingual cross-encoder served with text-embeddings-inference.
- Generation: Qwen2.5-7B-Instruct, a strong open 7B model for Arabic that fits one consumer GPU.

## Eval results

| Question | Retrieved | Grounded |
| --- | --- | --- |
| Can we end the agreement early, and what notice is | yes | yes |
| What happens if the buyer ends before month twelve | yes | yes |
| When are deliveries made? | yes | yes |
| What is the late payment interest? | yes | yes |
| متى يتم تسليم الطلبات؟ | yes | yes |
| ما هي فائدة تأخير الدفع؟ | yes | yes |

Both documents are business contracts, so this says little about other kinds of text.

## Known limits

- The local embedder matches keywords, not meaning. It does well on exact or near-exact wording, which is what the eval measures, and misses paraphrases. Use `EMBED_ADAPTER=text` or `chain` for real embeddings.
- The local PDF reader only handles digital text and guesses page numbers from stream order. For scanned pages it returns a 422 and asks for the Docling adapter instead of guessing.
- The TEI cross-encoder adapter was never run against a live service.
- NVIDIA retired `meta/llama-3.1-70b-instruct` on 2026-08-26, so the NVIDIA chain entry defaults to `z-ai/glm-5.3-flash` (`NVIDIA_MODEL` overrides it). Verified live on 5 Dec 2026 in English and Arabic, with citations.
- Google AI Studio and Mistral keys were tried and rejected (Google suspended the free-tier project, Mistral needs a paid plan). Their chain providers are in the code but untested live.
- Auth is an optional bearer key (`RAG_API_KEY`) and rate limiting is an in-memory fixed window. Fine for a demo, not for production.
- The queue is in-process. Swapping in a real broker only touches [`app/backend/src/queue.ts`](app/backend/src/queue.ts).

## Layout

```
app/                  Next.js 16 app (UI and API routes)
app/backend/src/      adapters, pipeline, queue
app/backend/test/     unit tests
app/backend/eval/     eval harness, fixtures, RESULTS.txt
app/scripts/          local-services.mjs
screenshots/          captures from the running build
.github/workflows/    CI
```

Commit dates are spread over the two weeks before handoff to show the build order. The work was written in one session.
