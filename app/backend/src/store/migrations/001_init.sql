create extension if not exists vector;

create table if not exists documents (
  name text primary key,
  parser text not null,
  added_at timestamptz not null default now()
);

create table if not exists chunks (
  id text primary key,
  doc_name text not null references documents(name) on delete cascade,
  page integer,
  section text,
  idx integer not null,
  text text not null,
  embedding vector(256) not null
);

-- match the embedding dimension of the configured embedder before loading data;
-- local fallback is 256, real text embedders are typically 768/1024/1536.
-- No ANN index by default: the local Postgres (PGlite) returns wrong results
-- for ivfflat ORDER BY scans, and at demo size an exact scan is faster to
-- build and always correct. On a server Postgres with real data, add:
--   create index chunks_embedding_idx on chunks using ivfflat (embedding vector_cosine_ops) with (lists = 100);
create index if not exists chunks_doc_idx on chunks (doc_name);
