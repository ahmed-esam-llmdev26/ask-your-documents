-- Session scoping: every document belongs to the visitor session that
-- uploaded it, and the shared samples live in the 'public' session.
-- Apply after 001_init.sql.

alter table documents add column if not exists session text not null default 'public';
alter table chunks add column if not exists session text not null default 'public';

-- Re-key both tables on (session, ...) so two visitors can hold a document
-- with the same file name.
alter table chunks drop constraint if exists chunks_doc_name_fkey;
alter table documents drop constraint if exists documents_pkey;
alter table documents add primary key (session, name);
alter table chunks drop constraint if exists chunks_pkey;
alter table chunks add primary key (session, id);
alter table chunks
  add constraint chunks_doc_fkey foreign key (session, doc_name)
  references documents(session, name) on delete cascade;

create index if not exists chunks_session_idx on chunks (session);
