# Supabase schema

SQL migrations for the NextTechDaily Supabase project (auth + user data).
MongoDB remains the source of truth for news article content — Supabase stores
only authentication and per-user references (e.g. bookmarks).

## Applying migrations

There is no automated migration runner wired into this repo yet, so apply each
file once, in order, against the project this app authenticates against.

Easiest path (Supabase dashboard):

1. Open your project → **SQL Editor** → **New query**.
2. Paste the contents of the migration file and **Run**.
3. Confirm success (each migration is idempotent — safe to re-run).

Or with the Supabase CLI, if you use it: run the file's SQL against your
project's database.

## Migrations

- `migrations/0001_bookmarks.sql` — `public.bookmarks` table (user-owned
  article references) with Row Level Security: a user can only read, create,
  and delete their own bookmarks (`auth.uid() = user_id`). Unique
  `(user_id, article_id)` prevents duplicate saves. The migration also grants
  `select, insert, delete` to the `authenticated` role only (never `anon`), so
  the table is self-contained and does not rely on the project's default table
  privileges — a logged-out client is denied at the privilege layer as well as
  by RLS.
- `migrations/0002_notification_preferences.sql` — `public.notification_preferences`
  table (one row per user: `news_updates`, `market_updates`, `product_updates`)
  with Row Level Security: a user can only read, create, and update their own
  row (`auth.uid() = user_id`). Grants `select, insert, update` to
  `authenticated` only (no `delete`, no `anon`). Backs Settings → Notifications
  and the navbar bell. Stores preferences only — the app does not generate
  notification messages, so there is no messages/inbox table.

