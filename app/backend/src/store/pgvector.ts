import type { Chunk, VectorStore } from "../types.ts"

// Real adapter: pgvector on Postgres. Apply store/migrations/001_init.sql,
// set DATABASE_URL and RAG_STORE=pgvector. `pg` is an optional dependency;
// it is imported lazily so the keyless demo never loads it.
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
  return {
    name: "pgvector",
    async upsert(docName, chunks) {
      const p = await getPool()
      const client = await p.connect()
      try {
        await client.query("begin")
        await client.query("delete from chunks where doc_name = $1", [docName])
        await client.query(
          "insert into documents (name, parser, added_at) values ($1, $2, now()) on conflict (name) do update set added_at = now()",
          [docName, (chunks as unknown as { parser?: string }).parser ?? "unknown"],
        )
        for (const c of chunks) {
          await client.query(
            "insert into chunks (id, doc_name, page, section, idx, text, embedding) values ($1,$2,$3,$4,$5,$6,$7)",
            [c.id, c.docName, c.page, c.section, c.index, c.text, `[${(c.embedding ?? []).join(",")}]`],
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
    async query(embedding, k) {
      const p = await getPool()
      // The local wire server mishandles $1 for vector values (returns zero
      // rows), so the embedding goes in as a literal. Values are floats we
      // produced ourselves; k is an integer from code, never user input.
      const lit = `[${embedding.map((x) => Number(x)).join(",")}]`
      const limit = Math.max(1, Math.floor(k))
      const { rows } = await p.query(
        `select id, doc_name, page, section, idx, text, 1 - (embedding <=> '${lit}'::vector) as score from chunks order by embedding <=> '${lit}'::vector limit ${limit}`,
      )
      return rows.map((r) => ({ id: r.id, docName: r.doc_name, page: r.page, section: r.section, index: r.idx, text: r.text, score: r.score }))
    },
    async list() {
      const p = await getPool()
      const { rows } = await p.query(
        "select d.name, d.parser, d.added_at as \"addedAt\", count(c.id)::int as chunks from documents d left join chunks c on c.doc_name = d.name group by d.name, d.parser, d.added_at order by d.added_at desc",
      )
      return rows
    },
  }
}
