# NextTechDaily Backend Deduplication Plan

## Current State Analysis (Updated — Implementation Complete)
Current deduplication layers:
1. Ingestion-level: `articleRepository.articleExists({ id, url })` check before processing
2. DB-level: Unique index on `id` field in MongoDB
3. Upsert safety: `upsertArticle` updates existing doc by `id` instead of duplicating
4. Insert safety: `insertArticle` returns duplicate flag on E11000
5. **API-level** (NEW — Phase 13): `deduplicateArticles()` in `/api/news` endpoint, exact ID → normalized URL → title similarity fallback (0.95 threshold)
6. Enrichment cache: In-memory per-article cache (500-entry FIFO) dedupes Gemini calls within a process

## Implemented Layers
- **Layer 1 (Ingestion)**: Already implemented — `articleExists` checks id + normalized URL; title similarity fallback (0.9 threshold); `upsertArticle` for freshness
- **Layer 2 (DB)**: Already implemented — unique `{id:1}`, sparse unique `{normalizedUrl:1}`, `{publishedAt:-1}`
- **Layer 3 (API-level)**: ✅ IMPLEMENTED — `deduplicateArticles()` in `/api/news`, exact ID → normalized URL → title similarity (0.95 threshold), keeps most recent
- **Layer 4 (Background Cleanup)**: Script exists (`server/scripts/cleanupDuplicates.js`) — manual only, NOT wired into scheduler (per instruction: do not wire background cleanup)
- **Layer 5 (Verification)**: ✅ TESTED — 48 deterministic tests covering URL normalization, ID dedup, URL dedup, title similarity, API dedup, scheduler config, enrichment fallback, MongoDB indexes

## Remaining Issues
- `cleanupDuplicates.js` is a standalone script only — not automated (per instruction, do not wire into scheduler)
- `mapApiArticle.js` `trending: false` hardcoded — Trending Topics always empty (separate issue, out of scope)
- `position: fixed` and multi-item flex-row CSS not verified with real pixels (sandbox tool limitation)
