// Local backing services for the real adapters: Postgres+pgvector (PGlite,
// served over the wire protocol) and S3 (SeaweedFS). One command, no Docker:
//
//   node scripts/local-services.mjs
//
// Data persists under RAG_SERVICES_DIR (default ~/.rag-demo-services).
// The pgvector table is created with the embedding dimension of the active
// embedder (RAG_EMBED_DIM, default 1024 for the Cohere-served chain).
import { spawn } from "node:child_process"
import { mkdirSync, readFileSync, existsSync } from "node:fs"
import { homedir } from "node:os"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"

const dir = process.env.RAG_SERVICES_DIR ?? join(homedir(), ".rag-demo-services")
const pgPort = Number(process.env.RAG_PGPORT ?? 5439)
const s3Port = Number(process.env.RAG_S3_PORT ?? 8333)
const dim = Number(process.env.RAG_EMBED_DIM ?? 1024)
const bucket = process.env.S3_BUCKET ?? "rag-demo"
const weedBin = process.env.WEED_BIN ?? join(homedir(), "weed")
const here = dirname(fileURLToPath(import.meta.url))

mkdirSync(join(dir, "weed"), { recursive: true })

// --- Postgres + pgvector -----------------------------------------------------
const { PGlite } = await import("@electric-sql/pglite")
const { vector } = await import("@electric-sql/pglite/vector")
const { PGLiteSocketServer } = await import("@electric-sql/pglite-socket")

const db = new PGlite(join(dir, "pgdata"), { extensions: { vector } })
await db.waitReady

const migration = readFileSync(join(here, "../backend/src/store/migrations/001_init.sql"), "utf8")
  .replace("vector(256)", `vector(${dim})`)
await db.exec(migration)
console.log(`[pg] pgvector ready (dim ${dim})`)

const server = new PGLiteSocketServer({ db, port: pgPort, host: "127.0.0.1" })
await server.start()
console.log(`[pg] listening on 127.0.0.1:${pgPort} (DATABASE_URL=postgres://postgres:postgres@127.0.0.1:${pgPort}/postgres)`)

// --- S3 (SeaweedFS) ----------------------------------------------------------
if (existsSync(weedBin)) {
  const weed = spawn(weedBin, [
    "server",
    `-dir=${join(dir, "weed")}`,
    "-ip=127.0.0.1",
    "-master.port=9444",
    "-volume.port=8555",
    "-filer",
    "-filer.port=8666",
    "-s3",
    `-s3.port=${s3Port}`,
    `-s3.config=${join(here, "seaweed-s3.json")}`,
  ], { stdio: ["ignore", "pipe", "pipe"] })
  weed.stdout.on("data", (d) => process.stdout.write(`[s3] ${d}`))
  weed.stderr.on("data", (d) => process.stdout.write(`[s3] ${d}`))
  weed.on("exit", (code) => console.log(`[s3] exited (${code})`))

  // Wait for the S3 gateway, then create the bucket idempotently.
  const { S3Client, CreateBucketCommand, HeadBucketCommand } = await import("@aws-sdk/client-s3")
  const s3 = new S3Client({
    region: "us-east-1",
    endpoint: `http://127.0.0.1:${s3Port}`,
    forcePathStyle: true,
    credentials: { accessKeyId: "rag", secretAccessKey: "rag-demo-local" },
  })
  for (let i = 0; ; i++) {
    try {
      await s3.send(new HeadBucketCommand({ Bucket: bucket })).catch(async (e) => {
        if (e?.$metadata?.httpStatusCode === 404 || e?.name === "NotFound" || e?.name === "NoSuchBucket") {
          await s3.send(new CreateBucketCommand({ Bucket: bucket }))
          console.log(`[s3] bucket "${bucket}" created`)
        } else throw e
      })
      console.log(`[s3] ready on http://127.0.0.1:${s3Port} (bucket "${bucket}")`)
      break
    } catch (e) {
      if (i > 30) throw e
      await new Promise((r) => setTimeout(r, 1000))
    }
  }
} else {
  console.log(`[s3] skipped: weed binary not found at ${weedBin} (set WEED_BIN)`)
}

process.on("SIGINT", async () => { await server.stop(); await db.close(); process.exit(0) })
process.on("SIGTERM", async () => { await server.stop(); await db.close(); process.exit(0) })
