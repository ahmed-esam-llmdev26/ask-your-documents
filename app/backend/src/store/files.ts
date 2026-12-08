import { mkdir, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

// Original-file storage. Local fallback keeps uploads on disk next to the
// vector store; the S3/R2 adapter (FILES_ADAPTER=s3) ships the real object
// store. `@aws-sdk/client-s3` is imported lazily so the keyless demo never
// loads it.
export interface FileStore {
  name: string
  put(session: string, fileName: string, data: Uint8Array): Promise<string>
  remove(session: string, fileName: string): Promise<void>
}

// One directory per session, so two visitors uploading "contract.pdf" cannot
// overwrite each other and a deletion is scoped to its owner.
function safeSegment(value: string) {
  return value.replace(/[^\w.\-؀-ۿ]+/g, "_").slice(0, 120) || "file"
}

export function createLocalFileStore(dir: string): FileStore {
  const pathOf = (session: string, fileName: string) => join(dir, safeSegment(session), safeSegment(fileName))
  return {
    name: "local-disk",
    async put(session, fileName, data) {
      const path = pathOf(session, fileName)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, data)
      return path
    },
    async remove(session, fileName) {
      await rm(pathOf(session, fileName), { force: true })
    },
  }
}

export function createS3FileStore(opts: { endpoint?: string; region: string; bucket: string; accessKeyId: string; secretAccessKey: string }): FileStore {
  const keyOf = (session: string, fileName: string) => `${safeSegment(session)}/${safeSegment(fileName)}`
  const client = async () => {
    const { S3Client } = await import("@aws-sdk/client-s3")
    return new S3Client({
      region: opts.region,
      endpoint: opts.endpoint,
      // Local S3-compatible stores (SeaweedFS, MinIO) need path-style URLs.
      forcePathStyle: Boolean(opts.endpoint),
      credentials: { accessKeyId: opts.accessKeyId, secretAccessKey: opts.secretAccessKey },
    })
  }
  return {
    name: `s3 (${opts.bucket})`,
    async put(session, fileName, data) {
      const { PutObjectCommand } = await import("@aws-sdk/client-s3")
      const key = keyOf(session, fileName)
      await (await client()).send(new PutObjectCommand({ Bucket: opts.bucket, Key: key, Body: data }))
      return opts.endpoint ? `${opts.endpoint}/${opts.bucket}/${key}` : `s3://${opts.bucket}/${key}`
    },
    async remove(session, fileName) {
      const { DeleteObjectCommand } = await import("@aws-sdk/client-s3")
      await (await client()).send(new DeleteObjectCommand({ Bucket: opts.bucket, Key: keyOf(session, fileName) }))
    },
  }
}

export function resolveFileStore(env: NodeJS.ProcessEnv = process.env): FileStore {
  if (env.FILES_ADAPTER === "s3" && env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY) {
    return createS3FileStore({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION ?? "auto",
      bucket: env.S3_BUCKET,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    })
  }
  return createLocalFileStore(env.RAG_LOCAL_FILES ?? "backend/.data/files")
}
