import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

// Original-file storage. Local fallback keeps uploads on disk next to the
// vector store; the S3/R2 adapter (FILES_ADAPTER=s3) ships the real object
// store. `pg`-style lazy import keeps @aws-sdk/client-s3 optional.
export interface FileStore {
  name: string
  put(fileName: string, data: Uint8Array): Promise<string>
}

export function createLocalFileStore(dir: string): FileStore {
  return {
    name: "local-disk",
    async put(fileName, data) {
      const path = join(dir, fileName.replace(/[^\w.\-؀-ۿ]+/g, "_"))
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, data)
      return path
    },
  }
}

export function createS3FileStore(opts: { endpoint?: string; region: string; bucket: string; accessKeyId: string; secretAccessKey: string }): FileStore {
  return {
    name: `s3 (${opts.bucket})`,
    async put(fileName, data) {
      const { S3Client, PutObjectCommand } = await import("@aws-sdk/client-s3")
      const client = new S3Client({
        region: opts.region,
        endpoint: opts.endpoint,
        // Local S3-compatible stores (SeaweedFS, MinIO) need path-style URLs.
        forcePathStyle: Boolean(opts.endpoint),
        credentials: { accessKeyId: opts.accessKeyId, secretAccessKey: opts.secretAccessKey },
      })
      await client.send(new PutObjectCommand({ Bucket: opts.bucket, Key: fileName, Body: data }))
      return opts.endpoint ? `${opts.endpoint}/${opts.bucket}/${fileName}` : `s3://${opts.bucket}/${fileName}`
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
