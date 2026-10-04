-- Migration 0002: per-user notification preferences
--
-- Creates public.notification_preferences — the three notification opt-ins a
-- signed-in user controls from Settings → Notifications (and reaches via the
-- navbar bell). This stores PREFERENCES only; NextTechDaily does not (yet)
-- generate real notification messages, so there is deliberately no messages /
-- inbox / unread table and no fabricated alerts.
--
-- Exactly one row per user (user_id is the primary key). Row Level Security
-- guarantees a user can only ever SELECT / INSERT / UPDATE their OWN row
-- (auth.uid() = user_id). There is no DELETE policy — a preferences row is
-- created once and thereafter updated in place. Mirrors the ownership model of
-- migration 0001 (bookmarks).
--
-- Idempotent: safe to re-run. Apply it in the Supabase SQL editor (or via the
-- Supabase CLI) against the project this app authenticates against.

create table if not exists public.notification_preferences (
  user_id        uuid        primary key references auth.users (id) on delete cascade,
  news_updates    boolean     not null default true,
  market_updates  boolean     not null default true,
  product_updates boolean     not null default false,
  updated_at     timestamptz not null default now()
);

-- Lock the table down: with RLS enabled and no permissive policy, all access
-- is denied until a policy explicitly allows it.
alter table public.notification_preferences enable row level security;

-- Table-level privileges: only the signed-in role may touch the table at all
-- (never anon — a logged-out client has no preferences). No DELETE: a row is
-- create-once, update-in-place. Self-contained rather than relying on the
-- project's default-privilege configuration.
grant select, insert, update on public.notification_preferences to authenticated;

-- Ownership-scoped policies. auth.uid() is the verified subject of the caller's
-- JWT; each policy ties the row to exactly that user, enforced server-side.

drop policy if exists "notification_prefs_select_own" on public.notification_preferences;
create policy "notification_prefs_select_own"
  on public.notification_preferences
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "notification_prefs_insert_own" on public.notification_preferences;
create policy "notification_prefs_insert_own"
  on public.notification_preferences
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "notification_prefs_update_own" on public.notification_preferences;
create policy "notification_prefs_update_own"
  on public.notification_preferences
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
