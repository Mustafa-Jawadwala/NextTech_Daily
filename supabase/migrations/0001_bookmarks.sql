-- Migration 0001: persistent user bookmarks
--
-- Creates public.bookmarks — a signed-in user's saved NextTechDaily articles.
-- The table stores only a REFERENCE to an article (article_id), never a copy
-- of its content: MongoDB remains the source of truth for the article itself.
--
-- Row Level Security guarantees a user can only ever SELECT / INSERT / DELETE
-- their OWN rows (auth.uid() = user_id). There is deliberately NO blanket
-- "authenticated can access everything" policy and NO update policy — a
-- bookmark is create/delete only.
--
-- Idempotent: safe to re-run. Apply it in the Supabase SQL editor (or via the
-- Supabase CLI) against the project this app authenticates against.

-- gen_random_uuid() lives in the pgcrypto extension.
create extension if not exists "pgcrypto";

create table if not exists public.bookmarks (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references auth.users (id) on delete cascade,
  article_id  text        not null,
  created_at  timestamptz not null default now(),
  -- A user cannot bookmark the same article twice.
  constraint bookmarks_user_article_unique unique (user_id, article_id)
);

-- Every lookup is "my bookmarks, newest saved first". The unique
-- (user_id, article_id) index already makes user_id the leading equality key;
-- this composite additionally covers the ORDER BY created_at desc.
create index if not exists bookmarks_user_created_idx
  on public.bookmarks (user_id, created_at desc);

-- Lock the table down: with RLS enabled and no permissive policy, all access
-- is denied until a policy explicitly allows it.
alter table public.bookmarks enable row level security;

-- Table-level privileges. RLS decides WHICH rows a caller sees; a GRANT decides
-- whether the caller's role may touch the table at all. Grant only the signed-in
-- role (authenticated) create/read/delete — deliberately NOT the anonymous role,
-- so a logged-out client is denied at the privilege layer too (defense in depth
-- alongside RLS; the app never queries bookmarks while logged out). No UPDATE:
-- a bookmark is create/delete only. This makes the migration self-contained
-- rather than relying on the project's default-privilege configuration.
grant select, insert, delete on public.bookmarks to authenticated;

-- Ownership-scoped policies. auth.uid() is the verified subject of the caller's
-- JWT; each policy ties a row to exactly that user, enforced server-side.

drop policy if exists "bookmarks_select_own" on public.bookmarks;
create policy "bookmarks_select_own"
  on public.bookmarks
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "bookmarks_insert_own" on public.bookmarks;
create policy "bookmarks_insert_own"
  on public.bookmarks
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "bookmarks_delete_own" on public.bookmarks;
create policy "bookmarks_delete_own"
  on public.bookmarks
  for delete
  to authenticated
  using (auth.uid() = user_id);
