import type { Chunk, VectorStore } from "../types.ts"

// Real adapter: pgvector on Postgres. Apply store/migrations/*.sql in order,
// set DATABASE_URL and RAG_STORE=pgvector. `pg` is an optional dependency; it
// is imported lazily so the keyless demo never loads it.
export function createPgVectorStore(databaseUrl: string, dim: number): VectorStore {
  let pool: import("pg").Pool | null = null
  const getPool = async () => {
    if (!pool) {
      const { Pool } = await import("pg")
      // max 1: the local Postgres (PGlite wire server) is single-connection.
      pool = new Pool({ connectionString: databaseUrl, max: 1 })
    }
    return pool
  }
  const checkDim = (embedding: number[] | undefined) => {
    const size = embedding?.length ?? 0
    if (size !== dim) {
      throw new Error(
        `embedding size ${size} does not match the vector(${dim}) column. ` +
          "Set the store dimension to the embedder's, or re-index with the current embedder.",
      )
    }
    if (!embedding!.every((x) => Number.isFinite(x))) throw new Error("embedding contains a non-finite number")
  }
  return {
    name: "pgvector",
    async upsert(session, docName, chunks) {
      const p = await getPool()
      const client = await p.connect()
      try {
        await client.query("begin")
        await client.query("delete from chunks where session = $1 and doc_name = $2", [session, docName])
        await client.query(
          "insert into documents (session, name, parser, added_at) values ($1, $2, $3, now()) on conflict (session, name) do update set parser = excluded.parser, added_at = now()",
          [session, docName, (chunks as unknown as { parser?: string }).parser ?? "unknown"],
        )
        for (const c of chunks) {
          checkDim(c.embedding)
          await client.query(
            "insert into chunks (session, id, doc_name, page, section, idx, text, embedding) values ($1,$2,$3,$4,$5,$6,$7,$8::vector)",
            [session, c.id, c.docName, c.page, c.section, c.index, c.text, `[${c.embedding!.join(",")}]`],
          )
        }
        await client.query("commit")
      } catch (e) {
        await client.query("rollback")
        throw e
      } finally {
        client.release()
      }
    },
    async query(sessions, embedding, k) {
      const p = await getPool()
      checkDim(embedding)
      // The local wire server mishandles a bound vector parameter (returns
      // zero rows), so the embedding goes in as a literal. The values are
      // floats we produced ourselves and checkDim has vetted them; k is an
      // integer from code, never user input.
      const lit = `[${embedding.map((x) => Number(x)).join(",")}]`
      const limit = Math.max(1, Math.floor(k))
      const { rows } = await p.query(
        `select id, doc_name, page, section, idx, text, 1 - (embedding <=> '${lit}'::vector) as score
           from chunks where session = any($1::text[])
          order by embedding <=> '${lit}'::vector limit ${limit}`,
        [sessions],
      )
      return rows.map((r) => ({ id: r.id, docName: r.doc_name, page: r.page, section: r.section, index: r.idx, text: r.text, score: r.score }))
    },
    async list(sessions) {
      const p = await getPool()
      const { rows } = await p.query(
        `select d.session, d.name, d.parser, d.added_at as "addedAt", count(c.id)::int as chunks
           from documents d left join chunks c on c.session = d.session and c.doc_name = d.name
          where d.session = any($1::text[])
          group by d.session, d.name, d.parser, d.added_at
          order by d.added_at desc`,
        [sessions],
      )
      return rows
    },
    async remove(session, docName) {
      const p = await getPool()
      const { rowCount } = await p.query("delete from documents where session = $1 and name = $2", [session, docName])
      return (rowCount ?? 0) > 0
    },
  }
}
