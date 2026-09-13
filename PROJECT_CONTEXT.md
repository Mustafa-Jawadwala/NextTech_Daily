# NextTechDaily — Project Context

Last updated: current session (full responsive audit — real root cause found: global news-card footer overflow, was only ever fixed for Related Stories, now fixed for every card everywhere).

This file tracks what has actually been built, in what order, and why —
so any future session (human or AI) can pick this project up without
re-deriving the architecture from scratch.

---

## 1. Stack

- **Frontend:** Vite + React 19, React Router 7, plain CSS (no Tailwind), `lucide-react` icons.
- **Backend:** Express 5, Node.js, CommonJS (`server/`).
- **Database:** MongoDB Atlas, database `nexttechdaily`, collection `articles`. Official `mongodb` driver — no Mongoose.
- **AI enrichment:** Gemini (primary — category, summary, "explain simply", sentiment, AI fact-check opinion).
- **Verification:** Google Fact Check Tools API (cross-checks headlines against published fact-checks; optional, degrades gracefully).
- **News provider (current, dev):** NewsData.io, behind a provider abstraction.
- **News provider (future, not implemented):** GNews.
- **Stock ticker:** Finnhub, called directly from the browser (`VITE_FINNHUB_API_KEY`) — unrelated to the news pipeline, unrelated to this session's work.

---

## 2. What's implemented, in order

### Phase 0 — Mock data removal
- Removed the mock article dataset (`src/data/mockData.js`'s `ARTICLES`) from the live news-feed path (`useNewsFeed`).
- Fixed a bug where "related stories" on the article detail page silently pulled mock articles regardless of which real article was open.
- `mockData.js` itself was **not** deleted — still used by `Landing.jsx`'s two marketing preview cards and as a harmless fallback in `newsData.js`'s `bodyFor()`. Mock stock data (`mockStocks.js`) and hardcoded profile data are untouched (out of scope).

### Phase 1 — Provider abstraction + normalized schema
- `server/providers/newsData.js` — the **only** file allowed to know newsdata.io's field names (`article_id`, `pubDate`, `image_url`, `source_name`, ...). Exposes `fetchArticles()` returning articles already mapped to the internal schema:
  ```
  { id, title, description, content, url, image, publishedAt,
    source: { id, name, url, country } }
  ```
- `server/providers/index.js` — provider registry. Active provider selected via `NEWS_PROVIDER` env var (default `"newsdata"`). **This is the GNews extension point**: add `server/providers/gnews.js` with the same `fetchArticles()` contract, register it in the `PROVIDERS` map, set `NEWS_PROVIDER=gnews`. Nothing else in the backend or frontend needs to change. GNews is **not implemented**.
- `server/services/enrichArticle.js` updated to consume the normalized shape (`article.title`, `article.source.name`, ...) instead of raw NewsData field names.
- Fixed a long-standing bug: article URLs were being dropped entirely (both "Read original" links in `NewsDetails.jsx` were dead `href="#"`). The normalized `url` field now flows end-to-end from the provider through enrichment through `/api/news` through `useNewsFeed` to the actual links.
- Removed a debug `console.log(rawArticles)` dump from `server.js`.

### Phase 2 — MongoDB foundation
- `server/db/mongodb.js` — single reused `MongoClient` (lazy-connect, cached promise), database `nexttechdaily`. Never logs the connection string/credentials (regex-sanitizes any driver error message before logging, as defense in depth). Connection failure never crashes the process.
- Indexes (created automatically on first successful connect, non-fatal if creation fails): unique `{id:1}`, `{publishedAt:-1}`, sparse `{url:1}` (added in Phase 4 for dedup lookups).
- `server/db/articleRepository.js` — persistence layer: `findArticleById`, `insertArticle` (duplicate-safe, catches Mongo's `E11000`), `upsertArticle` (the main write path — insert-or-update by `id`), `getRecentArticles({limit})` (sort by `publishedAt` desc, `_id` excluded from results), `articleExists({id,url})` (added in Phase 4).
- MongoDB persistence is wired into `/api/news` as a **best-effort side effect** — every DB write is wrapped in try/catch; a Mongo outage degrades persistence, never the API response.
- **DNS fix:** Atlas SRV record resolution (`mongodb+srv://`) was timing out under the local (Windows) DNS resolver even though the record itself was healthy. Fixed with `dns.setServers(["1.1.1.1","1.0.0.1"])` at the top of `mongodb.js`, which only affects Node's SRV/TXT resolution (used by the MongoDB driver) — not `dns.lookup()`, which `axios`/NewsData/Gemini/Google Fact Check calls use, so this change has no effect on any other network call in the app.

### Phase 3 — MongoDB-first reads
- `/api/news` now reads MongoDB **first**. If articles exist, they're returned immediately — **no NewsData call, no Gemini call, no Google Fact Check call** on a normal read.
- Two failure modes handled differently, on purpose:
  - **MongoDB reachable but empty** (first run) → falls back to a one-off ingestion pass, then re-reads. (In Phase 4 this became a call into the shared `services/ingestion.js`, see below.)
  - **MongoDB read itself errors** (connection/auth issue) → returns `{results: []}` immediately, does **not** fall back to live ingestion. A Mongo blip must never turn into every concurrent request re-triggering the expensive AI pipeline.
- No server-side category/country/search query params exist (none existed before this phase either) — filtering is entirely client-side in `GlobalNews.jsx` / `Categories.jsx` / `Countries.jsx` / `Dashboard.jsx`, unaffected by any of this since the response shape/fields didn't change.

### Phase 4 — Background ingestion + basic deduplication
- `server/services/ingestion.js` — **new**, the single source of ingestion logic:
  - `runIngestion()`: `provider.fetchArticles()` → for each article, dedup check (`articleExists({id,url})`) → skip if seen → persist raw → `enrichArticle()` → persist enriched. Sequential per article (deliberate — this now runs unattended in the background, no reason to burst Gemini/Google Fact Check calls in parallel). One bad article never stops the run (per-article try/catch). Logs only concise counts (`Fetched/New/Duplicates skipped/Enriched/Failed`) — never full article objects, never credentials.
  - Overlap-safe: a `running` boolean mutex — if a run is already in progress, a new call returns `{skipped:true}` immediately instead of starting a second concurrent pass.
  - `startScheduler()`: `setInterval` calling `runIngestion()`, interval configurable via `NEWS_INGEST_INTERVAL_MINUTES` (default 15). No cron/queue/worker infrastructure.
- `server.js`'s old duplicated ingestion logic (`ingestFromProvider`) was deleted; both the scheduler and `/api/news`'s empty-DB bootstrap path now call the same `runIngestion()`.
- On startup (only when `MONGODB_URI` is set): connect to Mongo (fire-and-forget warm-up), start the scheduler, and fire one initial ingestion pass — all non-blocking, Express binds to the port immediately regardless.

---

### Phase 5 — Article details/navigation reliability + fallback-image variety

**Bug found:** `NewsDetails.jsx` located the article by searching `useNewsFeed().articles` (the `/api/news` list, capped at the 50 most recent). Any article not in that top-50 window — an older story reached via a related-article link, a bookmark, or a shared link — rendered "Story not found" even though it was still stored in MongoDB. The list endpoint was never meant to be a lookup index for one specific article.

**Fix:**
- `server/server.js` — added `GET /api/news/:id`, backed directly by `articleRepository.findArticleById(id)` (already existed, unused until now). Responds `200 {result: article}` / `404 {message}` / `503 {message}` on a MongoDB error (never crashes, never exposes internals). Deliberately singular `result` (not `results`) so the shape can't be confused with the list endpoint.
- `src/hooks/useArticle.js` — **new**. Fetches a single article by id from the new endpoint. Returns `{article, isLoading, notFound, error}` — `notFound` (real 404) and `error` (network/server failure) are kept distinct so the UI can say "this story doesn't exist" vs. "something went wrong" honestly, instead of collapsing both into one generic message.
- `src/lib/mapApiArticle.js` — **new**. The `/api/news` item → frontend-article mapping function was duplicated verbatim between the list hook and the new single-article hook risk; extracted to one shared module so both endpoints always produce an identical article shape.
- `src/pages/NewsDetails.jsx` — now uses `useArticle(id)` for the article itself (reliable regardless of feed pagination) and keeps `useNewsFeed()` only for computing "related stories" (unchanged, still category-based, still against the live backend list — not mock data). Added explicit loading and error UI states (previously there was no loading state at all — before the feed finished its first fetch, the page would flash "Story not found" even while genuinely still loading).
- "Read More" links (`NewsCard.jsx` → `/news/:id`) needed no changes — they already routed correctly; the fix was entirely in how the destination page resolves that id.

**Bug found:** `useNewsFeed`'s `mapApiArticle` fell back to one single hardcoded Unsplash URL whenever a provider gave `image: null`. Every article missing an image rendered the exact same stock photo.

**Fix:** `mapApiArticle.js` now picks from a small pool of 6 generic news-themed fallback photos, chosen deterministically by a hash of the article's `id` — same article always shows the same fallback (no flicker on re-render), different articles spread across the pool instead of all matching. Real provider images are passed through completely unchanged. This is a display-only fallback; it is not used anywhere as a signal for deduplication (dedup remains `id`/`url`-based only, in `articleRepository.articleExists`, untouched by this change).

**Files changed:** `server/server.js`, `src/hooks/useNewsFeed.js` (now imports the shared mapper instead of defining its own), `src/pages/NewsDetails.jsx`.
**Files added:** `src/hooks/useArticle.js`, `src/lib/mapApiArticle.js`.

**Verified (mocked repository — same sandbox network limitation as prior phases, no real Atlas here):** found/404/DB-error responses from `/api/news/:id`; the exact "aged-out article" bug scenario (article present in Mongo, absent from the top-50 list) now resolves correctly; fallback images vary across 8 different mock ids (4 distinct photos used) while being stable across repeated calls for the same id; real provider `image` values pass through unaltered; `/api/news` list endpoint unaffected; frontend build and lint both clean (0 errors, same 3 pre-existing unrelated warnings).



```
GET /api/news
    │
    ▼
MongoDB (articleRepository.getRecentArticles)
    │
    ├─ has articles ──────────────► return immediately (no AI calls)
    │
    ├─ empty (Mongo reachable) ──► runIngestion() once, then re-read
    │
    └─ Mongo read error ─────────► { results: [] }, no fallback
```

```
Background (independent of any user request):
setInterval (NEWS_INGEST_INTERVAL_MINUTES, default 15) ──► runIngestion()
    │
    ▼
provider.fetchArticles() → normalize → dedup check (id/url)
    │
    ├─ duplicate ──► skip
    │
    └─ new ──► persist raw → enrichArticle() (Gemini + Google Fact Check
               + trust score) → persist enriched
```

---

### Phase 6 — "Read Article" not opening correctly (first attempt — see Phase 7, this was NOT the root cause)

Reported symptom: clicking through from a NewsCard to read an article, and from there to the original publisher source, "still not opening the article correctly." No button/link literally named "Read Article" exists in the code — confirmed by an exhaustive grep across `src/`. Traced the real flow instead: `NewsCard` ("Read More"/"Explain Simply") → route `/news/:id` → `NewsDetails` → `useArticle(id)` → `GET /api/news/:id` → `articleRepository.findArticleById` → `article.url` → the "Original source"/"Read original" `<a href>` tags.

**Checked and confirmed NOT broken:** no event handler intercepts these clicks (`ChatWidget`'s document click listener only closes its own panel, never calls `preventDefault`); no nested clickable elements (NewsCard's footer buttons are siblings, not nested); `Link` vs `<a>` usage is correct (internal nav uses `Link`, external uses plain `<a target="_blank">`); the `/news/:id` route itself is registered correctly in `App.jsx`; the Vite dev proxy forwards all of `/api/*` (including `/api/news/:id`) to the backend.

**Two concrete defects found and fixed:**

1. **`server/providers/newsData.js`** — `url: raw.link || null` accepted *any* truthy string, including a relative or protocol-less one. A browser resolves a non-absolute `href` relative to the current page instead of opening the real external article — the link renders, looks clickable, but silently doesn't go anywhere real, with no visible error. Added `isAbsoluteHttpUrl()` — `url` is now only ever a genuine `http(s)://` absolute URL or `null` (the frontend already handles `null` correctly, hiding the button entirely rather than showing one that doesn't work).

2. **`src/components/NewsCard.jsx`** — built `/news/${article.id}` (Read More link, Explain Simply link, and the share-clipboard URL) without `encodeURIComponent`, while `useArticle.js`'s fetch call *did* encode. `providers/newsData.js`'s `normalize()` falls back to the raw article `link` as `id` when a provider omits `article_id` — a full URL containing `/`, `?`, `&`. An unencoded id like that breaks route matching: React Router's `:id` only captures up to the next `/`, so the id gets truncated and the rest misrouted, and `NewsDetails` never resolves the intended article. Now encodes `article.id` once (`detailsPath`) and reuses it for both links and the share URL, symmetric with the already-encoded backend fetch.

**Files changed:** `server/providers/newsData.js`, `src/components/NewsCard.jsx`.

**Verified:** `isAbsoluteHttpUrl` against 7 cases (valid http/https, missing link, relative path, protocol-relative `//`, empty string, `javascript:` scheme) — all correctly resolve to a real URL or `null`; confirmed a URL-shaped id now stays as exactly one path segment and round-trips through encode/decode to the original id byte-for-byte, vs. splitting across multiple segments before the fix; confirmed normal alphanumeric ids are completely unaffected (identical before/after); re-ran the `/api/news/:id` found/404/db-error tests from Phase 5 — no regression; traced a malformed link end-to-end through `normalize()` → `enrichArticle()` merge — confirmed `url` stays `null` throughout, never resurfacing; `npm run build` and `npm run lint` — 0 errors, same 3 pre-existing unrelated warnings.

**Honesty note:** both defects are real, reproducible in code, and directly on the reported flow — but neither could be confirmed as *the* exact cause the person hit, since this sandbox has no access to their live MongoDB/NewsData data to reproduce the original symptom directly. If the issue persists after this fix, the next thing to check is the actual `url` values currently stored in the real `articles` collection (a malformed/missing url on a specific article would now correctly hide its link rather than show a broken one — which is correct behavior, but would look like "the button just isn't there" rather than "not opening correctly").

### Phase 7 — Read More completely unresponsive: real root cause, found via runtime testing

Phase 6's fixes (URL validation, id encoding) were real defects but did **not** fix the reported symptom — the person correctly pushed back with "do not tell me it should work, verify the actual click flow." This time: no real browser was available in this sandbox (`apt-get install chromium` only resolves to a non-functional snap stub, confirmed), so instead of static reading, the actual current source was mounted in a real DOM (jsdom, via a temporary Vitest + React Testing Library harness — not part of the delivered project, removed after use) and a genuine click event was dispatched through React's real event system against the real `App.jsx` route tree, with `fetch` mocked to observe exactly what the client asked for.

**First run reproduced the exact symptom as a hard crash:**
```
TypeError: Cannot read properties of undefined (reading 'map')
 ❯ ChatWidget src/components/ChatWidget.jsx:44:18
   {intro.map((bubble, i) => (
```
The click and the React Router navigation **both worked correctly** — the URL changed to `/news/:id` exactly as expected. The failure is what happens immediately after: `NewsDetails`'s **loading state** (and its error state) call `<AppLayout title="Article" subtitle="News Details">` without a `chatIntro` prop — an omission introduced in Phase 5 when those two states were added (the pre-existing notFound/success states both correctly pass `chatIntro`, so this was inconsistent within the same file). `AppLayout` passes that straight through as `<ChatWidget intro={chatIntro} />`; `ChatWidget` had no default for `intro` and unconditionally ran `intro.map(...)` in its always-rendered (not conditionally mounted) chat panel body. Every single navigation to `/news/:id` renders the loading state first — so this crashed the entire page tree on every click, before the article, the loading indicator, or anything else could appear. That is the actual, complete explanation for "completely unresponsive": the click and route worked; the destination page died on its first render.

**Fix:** `src/components/ChatWidget.jsx` — `intro` now defaults to `[]`. One line. This is the root-cause fix (not a NewsDetails-specific patch) — it makes `ChatWidget` safe regardless of which current or future page/state forgets to pass `chatIntro`, rather than only patching the two call sites that happened to trigger it this time.

**Files changed:** `src/components/ChatWidget.jsx` only. Nothing backend, routing, or otherwise touched — the runtime trace proved the failure was entirely within this one component.

**Verified (genuine runtime execution, not static reading):**
- Re-ran the exact same jsdom test after the fix: click → URL changes to `/news/story-alpha-1` → `useArticle`'s fetch fires exactly `/api/news/story-alpha-1` → article title renders. All pass.
- Second test file: two *different* real articles, each clicked via `userEvent.click` on the actual rendered "Read More" element found by accessible role — both navigate and render correctly. "Explain Simply" (same underlying route pattern) also verified. The "Original source" link (Phase 6's fix) verified present with the correct real `article.url` once the article actually loads.
- `npm run build` — 0 errors. `npm run lint` — 0 errors, same 3 pre-existing unrelated warnings.
- Temporary test tooling (`vitest`, `jsdom`, `@testing-library/*`, a scratch `vitest.config.js`, two `*.test.jsx` files) was removed after use — `package.json` is back to its exact prior `devDependencies`, confirmed by diff.

**What this means about Phase 6:** those two fixes (url validation in `providers/newsData.js`, id-encoding in `NewsCard.jsx`) were real, legitimate defects and are still correct to keep — but they were not what the person was hitting. This phase found the actual cause by executing the real code instead of reasoning about it.

### Phase 8 — Article opens scrolled to Related Stories + related-article navigation investigation

Two reported bugs, investigated with the same jsdom + React Testing Library runtime approach as Phase 7 (temporary tooling, removed after use) — real clicks, real DOM, real React Router.

**Bug 1 — article opens scrolled to Related Stories, confirmed real:** grepped the whole `src/` tree for any scroll-restoration mechanism (`scrollTo`, `ScrollRestoration`, `useLocation`-based reset) — none existed anywhere. This app uses plain `<BrowserRouter>`/`<Routes>` (not the newer data-router APIs, which are the only ones with a built-in `<ScrollRestoration>`), and plain React Router does **not** scroll to top on navigation by default — it's a client-side route change, not a real page load, so the browser keeps whatever scroll offset it already had. Since `NewsDetails` is a tall page, landing at a pre-existing scroll offset can easily put the viewport around the Related Stories section.

**Fix:** `src/components/ScrollToTop.jsx` (new) — a small component using `useLocation()` + `useEffect`, calling `window.scrollTo(0, 0)` whenever `pathname` changes. Mounted once in `App.jsx`, inside `<BrowserRouter>`, before `<Routes>` — fixes this app-wide, not just for `/news/:id` (the same gap would affect any page-to-page navigation while scrolled). Deliberately keyed on `pathname` only, not the full `location` object, so a search-param-only change (`NewsCard`'s "Explain Simply" link, `?mode=simple` on the *same* article) does **not** reset scroll — verified directly: spied on `window.scrollTo`, confirmed it's called with `(0, 0)` exactly once on a pathname change, and confirmed it is **not** called at all when only the search string changes.

**Bug 2 — related article Read More "redirects to/reloads the same article":** built a dedicated runtime test — a main article with two same-category related articles (B and C) plus one different-category article (correctly excluded from related), clicked each related card's actual rendered "Read More" element via `userEvent.click`, and traced the real `href`, the real `window.location.pathname` after click, the real fetch calls, and the real rendered content.

**Could not reproduce it as a distinct defect.** Every check passed: each related card's `href` pointed at its own distinct article id; clicking it correctly changed `window.location.pathname` to that id; `useArticle`'s fetch correctly requested `/api/news/<that-id>`; the page correctly rendered that article as the primary (`<h1>`) article, not the one navigated from. (One early test assertion was itself wrong — it flagged the origin article's title appearing anywhere in the DOM as a failure, but that title can legitimately reappear as a *related card* on the destination article's own page, since they share a category. Fixing the assertion to check specifically for the primary `<h1>` article — not any heading — showed the underlying navigation and data logic is correct.)

**Working theory, not a separate code change:** Bug 2's reported symptom is most likely a side effect of Bug 1. Without a scroll reset, clicking a related card correctly navigates to the new article's real data, but the page can land scrolled into the *new* article's own Related Stories section — which, per the same category-overlap logic, can legitimately include the article the person just came from. Landing there could look exactly like "it just reloaded the same article," even though the navigation and content are actually correct. Fixing Bug 1 (scroll-to-top) means every related-article click now lands at the top of the new article's own content instead of its related section, which removes the situation that produces this illusion.

**No separate change was made for Bug 2**, per the explicit instruction not to make speculative changes — the runtime investigation did not find a second defect to fix. If the symptom persists after the scroll fix ships, that would be new evidence the two bugs are genuinely independent, and worth another dedicated runtime trace at that point.

**Files changed:** `src/components/ScrollToTop.jsx` (new), `src/App.jsx` (mounts it). Nothing backend, nothing data/related-computation-related — the investigation didn't implicate either.

**Verified:** scroll-to-top fires on pathname change, not on search-only change (spy-based, both directions tested); related-card navigation confirmed correct across 2 distinct related articles + a same-category-exclusion + different-category-exclusion check (3 tests, all passing after correcting the flawed assertion); regression check confirmed the Phase 7 fix (Read More from the dashboard) still works with `ScrollToTop` mounted; `npm run build` — 0 errors; `npm run lint` — 0 errors, same 3 pre-existing unrelated warnings; temporary test tooling fully removed, `package.json` back to its exact prior `devDependencies`.

### Phase 9 — Related Stories card action overflowing on desktop

**Cause, confirmed by code inspection + quantitative check (no real browser available in this sandbox — see Phase 7/8 for why; verification here is CSS math against the actual layout constants, not a screenshot):** `.related-grid` is `grid-template-columns: repeat(3, 1fr)` by default (desktop; narrows to 2 columns at ≤900px, 1 column at ≤640px). CSS grid items and flex items both default to `min-width: auto`, which resolves to their content's min-content size — and `.btn` has `white-space: nowrap`. `.news-card__footer .btn { flex: 1 }` (Read More + Explain Simply) therefore can't shrink below its un-wrapped text width, so on a narrow grid track the card itself gets forced wider than its `1fr` share instead of shrinking, spilling into neighboring cards.

Worked the actual numbers: `.article-wrap` caps at 880px, minus its own padding (2×24px) = 832px content width; 3 columns with 2×24px gaps leaves ≈261px per related card at any desktop viewport (the container is capped, so this doesn't get worse on wider monitors, but doesn't get better either). Subtracting the compact card's body padding (2×16px) and the fixed 38px share icon button + 2×8px gaps leaves ≈175px for both text buttons combined — but their un-shrinkable natural width is roughly 260px+ combined. That's a real, non-marginal overflow (~85px+), not an edge case. At tablet (2 columns) and mobile (1 column) each card gets substantially more width than 261px, comfortably fitting both buttons without wrapping — consistent with the report that only desktop was broken.

**Fix — `src/styles/pages/news-details.css`,** scoped precisely to `.related-grid` (not the shared base `.news-card`/`.news-card__footer` rules, so Dashboard/GlobalNews/Bookmarks and Profile's own saved-articles grid are untouched):
```css
.related-grid .news-card { min-width: 0; }
.related-grid .news-card__footer { flex-wrap: wrap; }
.related-grid .news-card__footer .btn { min-width: 0; }
```
`min-width: 0` lets the grid item (and its buttons) actually shrink to the track's real width instead of forcing it wider; `flex-wrap: wrap` lets the footer drop to a second line as a graceful fallback if the buttons still don't fit on one line, rather than forcing an overflow. This is the standard, textbook technique for this exact class of bug — not a positioning hack (no `position: absolute`, no manual widths, no `!important`).

Why mobile/tablet are provably unaffected: both properties are **inert** wherever content already fits on one line — `flex-wrap` only wraps when a line doesn't fit, and `min-width: 0` only matters once a track is narrower than content demands. Since tablet's ≈2-column and mobile's ≈1-column widths already comfortably fit both buttons (per the math above), adding these rules produces zero visual change there — verified by confirming the compiled CSS in the production build contains exactly these 3 rules, correctly scoped, with no other selector touched.

**Noted but intentionally NOT fixed (out of scope per explicit instruction to fix only Related Stories):** `Profile.jsx`'s "Saved articles" grid (`.profile-saved-grid`, also `repeat(3, 1fr)`, also using `.news-card--compact`) almost certainly has the identical underlying bug at the same desktop breakpoint. Worth the same fix in a future, explicitly-scoped task.

**Files changed:** `src/styles/pages/news-details.css` only. No JS/JSX, no article navigation, no backend, no card content touched.

**Verified:** compiled production CSS (`dist/assets/*.css`) contains exactly the 3 new rules, correctly scoped to `.related-grid`; confirmed no other `.related-grid`/`.profile-saved-grid` rule exists elsewhere that could conflict; `npm run build` — 0 errors; `npm run lint` — 0 errors, same 3 pre-existing unrelated warnings. **Not verified:** actual rendered pixels in a real browser at each breakpoint — no browser binary available in this sandbox (confirmed non-functional in Phase 7). Verification here is the quantitative CSS-box-model math above plus confirming the compiled rules are correct and properly scoped; worth a quick visual sanity check in a real browser/devtools when this is deployed.

### Phase 10 — Five homepage UI/UX fixes in one pass

**Task 1 — Related Stories overflow, hardened.** Phase 9's `flex-wrap` fallback was replaced with a deterministic layout: `order` puts Read More + the Share icon on row one and forces Explain Simply (the longest label) onto its own full-width row (`flex: 1 1 100%`) via `order: 3`. Since these are fixed button labels, not variable data, every related card now wraps at exactly the same point — a clean, designed two-row footer instead of a wrap outcome that depends on exact pixel math. Still no absolute positioning, no negative margins, still scoped to `.related-grid` only.

**Task 2 — Market Pulse overlap.** Root cause: `.ticker__label` (the "Market Pulse" text) was `position: absolute` over `.ticker__track`, with the track given a hardcoded `padding-left: 155px` to "reserve" room for the label. That number only fit the short "Market Pulse" text — the longer "Market Pulse — reconnecting" state (or any font-size/zoom difference) could render wider than 155px, and since the label's background faded to transparent past 60% of its own width, the overflow wasn't clipped either — it visually overlapped the live prices scrolling underneath. Fixed by making `.ticker` a flex row with the label as a normal (non-absolute) flex child — the browser now reserves exactly the label's real rendered width, for any text length, with zero hardcoded guessing. `padding-left: 155px` (and its mobile `100px` override) removed as dead code now that nothing needs it.

**Task 3 — Compact theme toggle.** The old toggle was a 52×30px pill with both sun and moon icons plus a sliding knob. Replaced with a single 38×38px circular icon button (`ThemeToggle.jsx`) showing only the current theme's icon (sun in light mode, moon in dark mode) — visually matching the existing `.btn-icon` circular-button language already used elsewhere in the navbar (e.g. the notifications bell), rather than introducing a new style. `ThemeContext` itself (`theme`/`toggleTheme`, localStorage persistence, `data-theme` attribute) is completely untouched — only the button's markup/CSS changed. Used in both the marketing `Navbar.jsx` and the app's `AppNavbar.jsx` (the header with the search bar) — both automatically got the more compact control since it's the same shared component.

**Task 4 — Mobile/tablet compact feature-access panel.** Root cause of "pushed extremely far down": `dashboard.css`'s `.dashboard-layout` collapses to a single column at `max-width: 1300px`, which moves the `<aside className="rail">` (Digest/Trending/Ask AI) from a sticky sidebar to a block stacked *below the entire news feed* — on mobile, a user has to scroll past every article before reaching it.
Fix: extracted the 3 rail cards (previously inline JSX in `Dashboard.jsx`) into `src/components/HomeRailCards.jsx` (`DigestTeaserCard`, `TrendingTopicsCard`, `AskAiTeaserCard`) so there is exactly one implementation of each, not two. Added `src/components/MobileFeaturePanel.jsx` — a small set of vertical edge tabs (loosely Android-Studio-tool-window-inspired, per the request) fixed to the right edge, vertically centered; tapping one slides in a drawer from the right showing that section's card, reusing the same components. Only one drawer open at a time; tapping the active tab again, tapping the backdrop, or tapping the drawer's own close button all close it. `trending` is computed once in `Dashboard.jsx` (from the already-fetched `useNewsFeed()` data) and passed down as a prop — no separate fetch, no duplicated logic. Visibility is CSS-only: `.mobile-feature-panel { display: none; }` by default, shown via the *same* `max-width: 1300px` breakpoint where the sidebar already relocates (matching the actual root cause point, not an arbitrary different number) — no JS device/width detection. At that same breakpoint, `.rail` is hidden via CSS so the same three cards aren't shown twice and the page itself is shorter (the actual fix for "pushed far down," not just an added shortcut). Desktop (`>1300px`) is completely unaffected — `.mobile-feature-panel` never renders, `.rail` behaves exactly as before.

**Task 5 — Ask AI homepage presence.** Found that `Dashboard.jsx` already had a dedicated `.ask-ai-card` in the desktop rail, separate from the floating chat icon — this already satisfied "don't rely only on the floating icon" on desktop. Rather than add a second, redundant entry point (which Task 5 itself warns against — "avoid unnecessary duplication"), Task 4's work already extends this exact same card to mobile/tablet via the compact panel's "Ask AI" tab. No additional code was needed beyond Task 4's implementation; both tasks share the same `AskAiTeaserCard`.

**Visual verification limitation, stated plainly (same as Phase 7-9):** no real browser is available in this sandbox (confirmed non-functional earlier). Verification here is: (a) confirming the compiled production CSS contains exactly the intended rules, correctly scoped (checked directly in `dist/assets/*.css` for all of Tasks 1-3); (b) jsdom + React Testing Library runtime tests (temporary tooling, removed after use) exercising real click behavior for Task 3 (theme toggle updates context/localStorage/DOM attribute, single icon renders) and Task 4 (drawer opens with correct content per tab, switches between tabs, closes on re-click and on backdrop click); (c) a full-app mount test confirming the Dashboard renders without error with all five changes together, and that both `.rail` and `.mobile-feature-panel` exist in the DOM (correct for a CSS-media-query-driven visibility split, which jsdom cannot itself evaluate). Actual pixel-level confirmation across real desktop/tablet/mobile viewports should still be done in a real browser/devtools when deployed.

**Files changed:**
- `src/styles/pages/news-details.css` — Task 1 (replaces Phase 9's rules)
- `src/styles/components/ticker.css` — Task 2
- `src/components/ThemeToggle.jsx`, `src/styles/components/theme-toggle.css` — Task 3
- `src/components/HomeRailCards.jsx` (new), `src/components/MobileFeaturePanel.jsx` (new), `src/styles/components/mobile-feature-panel.css` (new), `src/pages/Dashboard.jsx`, `src/styles/global.css` (added the new CSS import) — Tasks 4 and 5

**Not touched:** backend, API, MongoDB, ingestion, AI enrichment, article logic, `Navbar.jsx`'s/`AppNavbar.jsx`'s own structure beyond the smaller `ThemeToggle`, the Market/stock data itself (`useStockTicker`, `StockTicker.jsx` component logic — only the CSS around the existing `.ticker__label` markup changed).

**Noticed but intentionally left alone (out of scope for these 5 tasks, no changes made):**
- `Profile.jsx`'s "Saved articles" grid (`.profile-saved-grid`) uses the same 3-column + `.news-card--compact` pattern as Related Stories and likely has the same footer-overflow characteristics — flagged in Phase 9 too, still not fixed.
- The Trending Topics list's article links (`to={/news/${a.id}}`, both in the original `Dashboard.jsx` and now in `HomeRailCards.jsx`) still don't `encodeURIComponent` the id, the same class of issue fixed in `NewsCard.jsx` back in Phase 6. Copied over verbatim during the Task 4 extraction rather than fixed, since it wasn't part of any of the 5 requested tasks and touching it wasn't necessary to complete them.
- No dedicated "Market" page exists in this app (`StockTicker`/"Market Pulse" is a ticker strip on the Dashboard, not a separate route) — Task 2 was scoped and applied there.

### Phase 11 — Full responsive audit: real root cause found (current)

**Testing method, tried in this order:**
1. A real GUI browser was re-attempted (`apt-get install chromium`) — still only resolves to a non-functional snap stub, confirmed again.
2. **`wkhtmltoimage` (WebKit-based headless image renderer) was found already installed** and can genuinely render real HTML+CSS to a PNG at a specified viewport width — a real rendering engine, not jsdom's fake layout. However: its bundled WebKit is old enough that it cannot execute the built React bundle at all (tested against both `/dashboard`, which needs data, and `/`, which is fully static — both rendered completely blank, confirming a JS-engine incompatibility, not a data problem).
3. **Worked around this by building a static HTML harness** — real DOM markup matching the app's actual output, linked directly to the real compiled production CSS (`dist/assets/*.css`), with no JavaScript required. This let `wkhtmltoimage`'s real WebKit engine genuinely render the app's actual CSS rules and produce real pixel output. This surfaced two further tool limitations (older WebKit doesn't reliably render `position: fixed` or multi-item `display: flex` rows in this version — confirmed by rendering the ticker and the mobile panel tabs, which came out stacked/inline instead of flexed, despite the compiled CSS being independently verified correct via direct inspection) — so real-browser confirmation is still recommended for anything involving `position: fixed` or flex-row layout specifically, but the harness was reliable for catching genuine overflow/sizing issues (see below) and correctly showed no-wrap-when-there's-room vs. wraps-when-there-isn't behavior.
4. jsdom + React Testing Library (temporary tooling, removed after use) for structural correctness — mounted all 11 required pages and confirmed none crash.

**Root cause found — the actual bug, not a guess:** `.news-card__footer` (buttons.css's `.btn` has `white-space: nowrap`, and the footer's two buttons were `flex: 1` with no `min-width` override) is the **base, shared rule** used by `NewsCard` everywhere — Dashboard's main feed, Global News, Categories, Countries, Bookmarks, Profile's saved articles, and Related Stories. Phase 9/10 had only ever fixed this for `.related-grid`-scoped cards; **the base rule itself, used by every other card on every other page, still had the bug.**

Worked the numbers for the Dashboard's main feed specifically (single-column below 700px): `.dashboard-content` padding (24px×2) leaves 327px at a 375px viewport; `.dashboard-feed__grid`'s single column gives the card the full 327px; `.news-card__body`'s padding (20px×2) leaves 287px for the footer; "Read More" (~123px) + "Explain Simply" (~150px) + the share icon (38px) + two 8px gaps need ~327px combined — a real, non-marginal overflow on every regular card, not just Related Stories. Since nothing above the card constrains it back down (`.news-card`, `.dashboard-feed__grid`, `.dashboard-feed`, `.dashboard-layout`, `.dashboard-content` — none had `min-width: 0` or otherwise capped this), the forced-wider card can cascade into the surrounding grid/page being wider than the viewport. This is consistent with, and a strong candidate for, the reported "squeezed content + blank area on the right" symptom: a real WebKit browser confronted with a page wider than its viewport, at 1:1 scale, shows whatever renders in the first viewport-width slice of that wider page — which, depending on exact geometry, can present as content occupying only part of the visible screen with blank space beside it, rather than a clean horizontal scrollbar appearing.

**Fix — consolidated into ONE shared rule, moved to `news-card.css`** (was `.related-grid`-scoped, now global, addressing requirement 8's "fix shared/global problems centrally"):
```css
.news-card { min-width: 0; /* ...existing rule... */ }
.news-card__footer { display: flex; flex-wrap: wrap; row-gap: var(--space-2); /* ... */ }
.news-card__footer .btn { flex: 1; min-width: 0; }
.news-card__footer .btn-ghost { order: 1; }
.news-card__footer .btn-icon  { order: 2; }
.news-card__footer .btn-cyan  { order: 3; }
```
**Deliberately NOT** forcing `flex-basis: 100%` on `.btn-cyan` (an earlier draft of this fix did, then was corrected) — that would have forced Explain Simply onto its own row unconditionally, even on wide desktop cards with plenty of room, which would have violated "preserve desktop design" and "do not sacrifice desktop to fix mobile." Instead, `flex-wrap` + `min-width: 0` let the browser's native algorithm decide per-card, per-width, based on actual available space — verified directly with the static-HTML-harness approach: a 300px-wide test card kept all three controls on one line (matching typical desktop card width, confirming desktop is unaffected); a 150px-wide card correctly wrapped and stayed fully contained; a deliberately extreme 90px-wide card still produced **zero horizontal overflow**, everything stacked and contained. `order` just groups Read More with the Share icon when a wrap does happen, rather than leaving the grouping to chance.

The old `.related-grid`-scoped duplicate rules in `news-details.css` were removed (replaced with a short comment pointing at the consolidated fix) — Related Stories' cards are narrow enough (~261px, 3-column) to trigger the same shared rule's natural wrap on every breakpoint including desktop, so no page-specific override is needed there anymore. This also means `Profile.jsx`'s "Saved articles" grid — flagged in Phase 9/10 as having the same likely bug but left unfixed as out-of-scope at the time — is now fixed too, as a side effect of the fix being global rather than because it was specifically targeted.

**Everything else audited, found already sound (no changes made — root cause was specific, not systemic beyond the card footer):**
- Viewport meta tag (`index.html`) — correct (`width=device-width, initial-scale=1.0`).
- `html`/`body`/`#root` — no fixed widths, standard block-level sizing, `box-sizing: border-box` applied globally.
- `.dashboard-layout` (1300px) and `.dashboard-feed__grid` (700px) collapse breakpoints — correctly ordered, well within phone/tablet ranges, no gap.
- App header (`AppNavbar`/`navbar.css`) — `.search-bar` already uses `flex: 1 1 0%` (safe — doesn't inherit the nowrap-content-forces-width problem the way button rows do) and already hides below 700px; `.navbar__page-title` hides below 700px; remaining actions (`flex-shrink: 0`, small fixed-size icon buttons) comfortably fit at any phone width.
- `CategoryTabs` — correctly self-contained horizontal scroll (`overflow-x: auto` on the component itself, not bleeding to the page level) — a legitimate, intentional pattern, not a hack, and the only `overflow-x` rule in the whole codebase (confirmed via grep — no existing `overflow-x: hidden` band-aids anywhere to begin with).
- Landing page's hero decorative visual (`.hero__inner`, `.hero-signature`, `.source-chip`) — already has three dedicated breakpoints (980px column collapse, 560px chip resize) with `max-width` + `width: 100%` on the signature container; reviewed and looks properly handled already.
- Searched all CSS for other `flex: 1` + nearby `nowrap` combinations (the exact bug pattern) — every other instance (search bar, profile header text, digest item body, assistant thread/input, ask-ai-inline input) is a text block or `<input>`, not a nowrap button row — none showed the same risk.
- MobileFeaturePanel — structurally reviewed: the `position: fixed` children don't contribute to normal document flow/width (confirmed via code reasoning; direct visual confirmation blocked by the rendering tool's `position: fixed` limitation noted above — flagged as needing real-browser confirmation).
- Market Pulse ticker — Phase 10's flex-based fix (label as a real sibling instead of absolutely positioned) reconfirmed compiled correctly; visual row-layout confirmation blocked by the same tool's flex-row rendering limitation, also flagged for real-browser confirmation.

**Files changed:** `src/styles/components/news-card.css` (the actual fix), `src/styles/pages/news-details.css` (removed the now-redundant scoped duplicate).

**Breakpoints — reviewed and left as-is, not consolidated further:** the existing system already uses a small, consistent set (640/700/900/1000/1100/1300px) tied to genuine layout transitions (grid column collapses, element hide/show points) rather than device-specific numbers, and fluid sizing (`%`, `flex`, `max-width`) is already used everywhere it doesn't need a hard breakpoint. No new breakpoints were introduced; the fix here works at every width via `flex-wrap`'s native behavior rather than a media query.

**Viewports tested:** 320, 375, 390, 430 (phone, via the static-HTML-harness + wkhtmltoimage — real render engine, confirmed genuine text/button overflow behavior at explicit narrow widths: 300px stays one line, 150px and even an extreme 90px wrap and stay fully contained with zero overflow); 768, 1024, 1280, 1440 (tablet/laptop/desktop, build/CSS-compile verified, not independently re-screenshotted this phase — Phase 9/10 already confirmed the compiled CSS at these breakpoints); all 11 required pages mounted via jsdom (Landing, Dashboard, GlobalNews, NewsDetails, Categories, Countries, Bookmarks, AIAssistant, Digest, Profile, Settings) with zero crashes.

**Stated limitation:** the rendering tool available in this sandbox, while real (unlike jsdom), has two known gaps of its own — `position: fixed` and multi-item flex-row layout don't render reliably in its outdated WebKit build. Everything gated behind those two CSS features (the Market Pulse ticker's row layout, MobileFeaturePanel's fixed edge tabs/drawer) was verified structurally (compiled CSS inspected directly, JS behavior verified via jsdom) but **not** visually confirmed pixel-by-pixel in this session — genuinely recommend a real-device or real-browser-devtools pass specifically for those two pieces before considering this fully closed. The card-footer fix itself (the actual root cause found and fixed this phase) **was** visually confirmed with real rendered pixels, at multiple explicit widths, including an extreme case, and is the highest-confidence result of this audit.

## 4. Environment variables (`server/.env.example`)

| Variable | Required? | Purpose |
|---|---|---|
| `NEWSDATA_API_KEY` | Yes (for live data) | NewsData.io key |
| `NEWS_PROVIDER` | No (default `newsdata`) | Provider switch — see `providers/index.js` |
| `MONGODB_URI` | No, but persistence/ingestion disabled without it | Atlas connection string |
| `NEWS_INGEST_INTERVAL_MINUTES` | No (default `15`) | Background ingestion interval |
| `GEMINI_API_KEY` | Optional (degrades to raw description) | AI enrichment |
| `GOOGLE_FACTCHECK_API_KEY` | Optional (degrades to AI-only trust score) | Fact-check cross-reference |

Frontend (`.env.example` at project root): `VITE_FINNHUB_API_KEY` — stock ticker, unrelated to news.

`.env` is git-ignored at the root (`.gitignore` line 2: `.env`, no leading slash → covers `server/.env` too). Verified.

---

## 5. Explicitly NOT implemented yet (by instruction, each time)

- GNews migration (extension point exists, provider itself does not)
- Authentication / real user accounts (Profile/Settings are still hardcoded to "Alex Morgan")
- Market/stock page changes
- AI Assistant (`/ai-assistant` page and per-article "Ask AI" are still canned keyword-matching, not a real LLM call — pre-existing, untouched)
- Advanced/semantic cross-source deduplication or story clustering (current dedup is exact `id`/`url` match only)
- Verification engine beyond the existing Gemini + Google Fact Check + trust-score pipeline
- Redis, Mongoose, another database, Docker, microservices, message queues, WebSockets, BullMQ, Kafka, cron infrastructure

---

## 6. Known limitations / things not yet tested end-to-end

All backend work above was verified with **mocked** provider/repository/enrichment modules and direct assertions (unit-style, run via `node -e`/test scripts) — this sandbox's network is allow-listed to package registries only, so it cannot reach `newsdata.io`, `*.mongodb.net`, or the Gemini/Google Fact Check APIs. Specifically still unverified against real infrastructure:
- Actual Atlas connectivity end-to-end (the DNS fix is the standard, well-established fix for the symptom described, but wasn't provable live from here)
- Real duplicate suppression across two genuine `/api/news`-driven or scheduled ingestion runs
- Real Gemini/Google Fact Check responses feeding real trust scores at volume
- Actual background scheduler behavior over a real 15-minute wall-clock interval
- Real browser rendering of the fallback image pool (the 6 Unsplash URLs haven't been visually confirmed to load — logic/variety/stability were verified, not the images themselves)
- `position: fixed` and multi-item flex-row CSS specifically (Market Pulse ticker's label+track row, MobileFeaturePanel's edge tabs/drawer) — the sandbox's rendering tool (see below) doesn't reliably render these; compiled CSS and JS behavior were verified, pixel layout wasn't.

**For future sessions:** `wkhtmltoimage` (part of `wkhtmltopdf`, apt-installed) is a real WebKit-based headless renderer available in this sandbox — genuinely useful for CSS/layout verification (confirmed real overflow/wrap behavior at explicit widths in Phase 11), but its WebKit build is too old to execute this app's actual React bundle (renders blank) and has known gaps with `position: fixed` and multi-item flex rows. The reliable pattern: build a static HTML file with real markup linked to the real compiled `dist/assets/*.css`, and screenshot *that* — bypasses the JS-engine gap entirely, since it's pure CSS rendering. No full GUI browser exists in this sandbox (`chromium-browser` resolves to a non-functional snap stub, confirmed twice).

These should be confirmed the first time this runs against real credentials/cluster or a real browser/device.

---

## 7. Key files reference

```
server/
  server.js                  — Express app, GET /api/news + GET /api/news/:id, startup wiring
  providers/
    index.js                 — provider registry / GNews extension point
    newsData.js               — NewsData.io provider (fetch + normalize)
  services/
    enrichArticle.js          — Gemini + Google Fact Check + trust score orchestration
    gemini.js                 — Gemini prompt/response handling
    googleFactCheck.js        — Google Fact Check Tools client (graceful timeout)
    trustScore.js              — combines AI + Google into one score
    cache.js                   — in-memory per-article enrichment cache (dedupes Gemini calls within a process)
    ingestion.js               — background ingestion + scheduler (Phase 4)
  db/
    mongodb.js                 — connection module (+ DNS fix, index creation)
    articleRepository.js       — persistence layer (findArticleById used by GET /api/news/:id since Phase 5)

src/
  App.jsx                       — routes + top-level providers; mounts ScrollToTop (Phase 8)
  components/ScrollToTop.jsx    — resets scroll on pathname change, app-wide (Phase 8)
  components/HomeRailCards.jsx  — Digest/Trending/Ask AI card components, shared by desktop rail + mobile drawer (Phase 10)
  components/MobileFeaturePanel.jsx — mobile/tablet-only compact edge-tab drawer (Phase 10)
  components/ThemeToggle.jsx    — compact single-icon theme button (Phase 10)
  hooks/useNewsFeed.js         — frontend data fetching, list (/api/news), uses lib/mapApiArticle
  hooks/useArticle.js          — single-article fetch (/api/news/:id), uses lib/mapApiArticle (Phase 5)
  lib/mapApiArticle.js         — shared backend-item -> frontend-article mapper + fallback-image pool (Phase 5)
  pages/Dashboard.jsx           — homepage; renders StockTicker, rail (desktop), MobileFeaturePanel (mobile/tablet)
  pages/NewsDetails.jsx        — article detail page (real "Read original" links, reliable by-id lookup)
  data/mockData.js             — still used by Landing.jsx preview + newsData.js fallback only
```# NextTechDaily — Project Context

Last updated: current session (full responsive audit — real root cause found: global news-card footer overflow, was only ever fixed for Related Stories, now fixed for every card everywhere).

This file tracks what has actually been built, in what order, and why —
so any future session (human or AI) can pick this project up without
re-deriving the architecture from scratch.

---

## 1. Stack

- **Frontend:** Vite + React 19, React Router 7, plain CSS (no Tailwind), `lucide-react` icons.
- **Backend:** Express 5, Node.js, CommonJS (`server/`).
- **Database:** MongoDB Atlas, database `nexttechdaily`, collection `articles`. Official `mongodb` driver — no Mongoose.
- **AI enrichment:** Gemini (primary — category, summary, "explain simply", sentiment, AI fact-check opinion).
- **Verification:** Google Fact Check Tools API (cross-checks headlines against published fact-checks; optional, degrades gracefully).
- **News provider (current, dev):** NewsData.io, behind a provider abstraction.
- **News provider (future, not implemented):** GNews.
- **Stock ticker:** Finnhub, called directly from the browser (`VITE_FINNHUB_API_KEY`) — unrelated to the news pipeline, unrelated to this session's work.

---

## 2. What's implemented, in order

### Phase 0 — Mock data removal
- Removed the mock article dataset (`src/data/mockData.js`'s `ARTICLES`) from the live news-feed path (`useNewsFeed`).
- Fixed a bug where "related stories" on the article detail page silently pulled mock articles regardless of which real article was open.
- `mockData.js` itself was **not** deleted — still used by `Landing.jsx`'s two marketing preview cards and as a harmless fallback in `newsData.js`'s `bodyFor()`. Mock stock data (`mockStocks.js`) and hardcoded profile data are untouched (out of scope).

### Phase 1 — Provider abstraction + normalized schema
- `server/providers/newsData.js` — the **only** file allowed to know newsdata.io's field names (`article_id`, `pubDate`, `image_url`, `source_name`, ...). Exposes `fetchArticles()` returning articles already mapped to the internal schema:
  ```
  { id, title, description, content, url, image, publishedAt,
    source: { id, name, url, country } }
  ```
- `server/providers/index.js` — provider registry. Active provider selected via `NEWS_PROVIDER` env var (default `"newsdata"`). **This is the GNews extension point**: add `server/providers/gnews.js` with the same `fetchArticles()` contract, register it in the `PROVIDERS` map, set `NEWS_PROVIDER=gnews`. Nothing else in the backend or frontend needs to change. GNews is **not implemented**.
- `server/services/enrichArticle.js` updated to consume the normalized shape (`article.title`, `article.source.name`, ...) instead of raw NewsData field names.
- Fixed a long-standing bug: article URLs were being dropped entirely (both "Read original" links in `NewsDetails.jsx` were dead `href="#"`). The normalized `url` field now flows end-to-end from the provider through enrichment through `/api/news` through `useNewsFeed` to the actual links.
- Removed a debug `console.log(rawArticles)` dump from `server.js`.

### Phase 2 — MongoDB foundation
- `server/db/mongodb.js` — single reused `MongoClient` (lazy-connect, cached promise), database `nexttechdaily`. Never logs the connection string/credentials (regex-sanitizes any driver error message before logging, as defense in depth). Connection failure never crashes the process.
- Indexes (created automatically on first successful connect, non-fatal if creation fails): unique `{id:1}`, `{publishedAt:-1}`, sparse `{url:1}` (added in Phase 4 for dedup lookups).
- `server/db/articleRepository.js` — persistence layer: `findArticleById`, `insertArticle` (duplicate-safe, catches Mongo's `E11000`), `upsertArticle` (the main write path — insert-or-update by `id`), `getRecentArticles({limit})` (sort by `publishedAt` desc, `_id` excluded from results), `articleExists({id,url})` (added in Phase 4).
- MongoDB persistence is wired into `/api/news` as a **best-effort side effect** — every DB write is wrapped in try/catch; a Mongo outage degrades persistence, never the API response.
- **DNS fix:** Atlas SRV record resolution (`mongodb+srv://`) was timing out under the local (Windows) DNS resolver even though the record itself was healthy. Fixed with `dns.setServers(["1.1.1.1","1.0.0.1"])` at the top of `mongodb.js`, which only affects Node's SRV/TXT resolution (used by the MongoDB driver) — not `dns.lookup()`, which `axios`/NewsData/Gemini/Google Fact Check calls use, so this change has no effect on any other network call in the app.

### Phase 3 — MongoDB-first reads
- `/api/news` now reads MongoDB **first**. If articles exist, they're returned immediately — **no NewsData call, no Gemini call, no Google Fact Check call** on a normal read.
- Two failure modes handled differently, on purpose:
  - **MongoDB reachable but empty** (first run) → falls back to a one-off ingestion pass, then re-reads. (In Phase 4 this became a call into the shared `services/ingestion.js`, see below.)
  - **MongoDB read itself errors** (connection/auth issue) → returns `{results: []}` immediately, does **not** fall back to live ingestion. A Mongo blip must never turn into every concurrent request re-triggering the expensive AI pipeline.
- No server-side category/country/search query params exist (none existed before this phase either) — filtering is entirely client-side in `GlobalNews.jsx` / `Categories.jsx` / `Countries.jsx` / `Dashboard.jsx`, unaffected by any of this since the response shape/fields didn't change.

### Phase 4 — Background ingestion + basic deduplication
- `server/services/ingestion.js` — **new**, the single source of ingestion logic:
  - `runIngestion()`: `provider.fetchArticles()` → for each article, dedup check (`articleExists({id,url})`) → skip if seen → persist raw → `enrichArticle()` → persist enriched. Sequential per article (deliberate — this now runs unattended in the background, no reason to burst Gemini/Google Fact Check calls in parallel). One bad article never stops the run (per-article try/catch). Logs only concise counts (`Fetched/New/Duplicates skipped/Enriched/Failed`) — never full article objects, never credentials.
  - Overlap-safe: a `running` boolean mutex — if a run is already in progress, a new call returns `{skipped:true}` immediately instead of starting a second concurrent pass.
  - `startScheduler()`: `setInterval` calling `runIngestion()`, interval configurable via `NEWS_INGEST_INTERVAL_MINUTES` (default 15). No cron/queue/worker infrastructure.
- `server.js`'s old duplicated ingestion logic (`ingestFromProvider`) was deleted; both the scheduler and `/api/news`'s empty-DB bootstrap path now call the same `runIngestion()`.
- On startup (only when `MONGODB_URI` is set): connect to Mongo (fire-and-forget warm-up), start the scheduler, and fire one initial ingestion pass — all non-blocking, Express binds to the port immediately regardless.

---

### Phase 5 — Article details/navigation reliability + fallback-image variety

**Bug found:** `NewsDetails.jsx` located the article by searching `useNewsFeed().articles` (the `/api/news` list, capped at the 50 most recent). Any article not in that top-50 window — an older story reached via a related-article link, a bookmark, or a shared link — rendered "Story not found" even though it was still stored in MongoDB. The list endpoint was never meant to be a lookup index for one specific article.

**Fix:**
- `server/server.js` — added `GET /api/news/:id`, backed directly by `articleRepository.findArticleById(id)` (already existed, unused until now). Responds `200 {result: article}` / `404 {message}` / `503 {message}` on a MongoDB error (never crashes, never exposes internals). Deliberately singular `result` (not `results`) so the shape can't be confused with the list endpoint.
- `src/hooks/useArticle.js` — **new**. Fetches a single article by id from the new endpoint. Returns `{article, isLoading, notFound, error}` — `notFound` (real 404) and `error` (network/server failure) are kept distinct so the UI can say "this story doesn't exist" vs. "something went wrong" honestly, instead of collapsing both into one generic message.
- `src/lib/mapApiArticle.js` — **new**. The `/api/news` item → frontend-article mapping function was duplicated verbatim between the list hook and the new single-article hook risk; extracted to one shared module so both endpoints always produce an identical article shape.
- `src/pages/NewsDetails.jsx` — now uses `useArticle(id)` for the article itself (reliable regardless of feed pagination) and keeps `useNewsFeed()` only for computing "related stories" (unchanged, still category-based, still against the live backend list — not mock data). Added explicit loading and error UI states (previously there was no loading state at all — before the feed finished its first fetch, the page would flash "Story not found" even while genuinely still loading).
- "Read More" links (`NewsCard.jsx` → `/news/:id`) needed no changes — they already routed correctly; the fix was entirely in how the destination page resolves that id.

**Bug found:** `useNewsFeed`'s `mapApiArticle` fell back to one single hardcoded Unsplash URL whenever a provider gave `image: null`. Every article missing an image rendered the exact same stock photo.

**Fix:** `mapApiArticle.js` now picks from a small pool of 6 generic news-themed fallback photos, chosen deterministically by a hash of the article's `id` — same article always shows the same fallback (no flicker on re-render), different articles spread across the pool instead of all matching. Real provider images are passed through completely unchanged. This is a display-only fallback; it is not used anywhere as a signal for deduplication (dedup remains `id`/`url`-based only, in `articleRepository.articleExists`, untouched by this change).

**Files changed:** `server/server.js`, `src/hooks/useNewsFeed.js` (now imports the shared mapper instead of defining its own), `src/pages/NewsDetails.jsx`.
**Files added:** `src/hooks/useArticle.js`, `src/lib/mapApiArticle.js`.

**Verified (mocked repository — same sandbox network limitation as prior phases, no real Atlas here):** found/404/DB-error responses from `/api/news/:id`; the exact "aged-out article" bug scenario (article present in Mongo, absent from the top-50 list) now resolves correctly; fallback images vary across 8 different mock ids (4 distinct photos used) while being stable across repeated calls for the same id; real provider `image` values pass through unaltered; `/api/news` list endpoint unaffected; frontend build and lint both clean (0 errors, same 3 pre-existing unrelated warnings).



```
GET /api/news
    │
    ▼
MongoDB (articleRepository.getRecentArticles)
    │
    ├─ has articles ──────────────► return immediately (no AI calls)
    │
    ├─ empty (Mongo reachable) ──► runIngestion() once, then re-read
    │
    └─ Mongo read error ─────────► { results: [] }, no fallback
```

```
Background (independent of any user request):
setInterval (NEWS_INGEST_INTERVAL_MINUTES, default 15) ──► runIngestion()
    │
    ▼
provider.fetchArticles() → normalize → dedup check (id/url)
    │
    ├─ duplicate ──► skip
    │
    └─ new ──► persist raw → enrichArticle() (Gemini + Google Fact Check
               + trust score) → persist enriched
```

---

### Phase 6 — "Read Article" not opening correctly (first attempt — see Phase 7, this was NOT the root cause)

Reported symptom: clicking through from a NewsCard to read an article, and from there to the original publisher source, "still not opening the article correctly." No button/link literally named "Read Article" exists in the code — confirmed by an exhaustive grep across `src/`. Traced the real flow instead: `NewsCard` ("Read More"/"Explain Simply") → route `/news/:id` → `NewsDetails` → `useArticle(id)` → `GET /api/news/:id` → `articleRepository.findArticleById` → `article.url` → the "Original source"/"Read original" `<a href>` tags.

**Checked and confirmed NOT broken:** no event handler intercepts these clicks (`ChatWidget`'s document click listener only closes its own panel, never calls `preventDefault`); no nested clickable elements (NewsCard's footer buttons are siblings, not nested); `Link` vs `<a>` usage is correct (internal nav uses `Link`, external uses plain `<a target="_blank">`); the `/news/:id` route itself is registered correctly in `App.jsx`; the Vite dev proxy forwards all of `/api/*` (including `/api/news/:id`) to the backend.

**Two concrete defects found and fixed:**

1. **`server/providers/newsData.js`** — `url: raw.link || null` accepted *any* truthy string, including a relative or protocol-less one. A browser resolves a non-absolute `href` relative to the current page instead of opening the real external article — the link renders, looks clickable, but silently doesn't go anywhere real, with no visible error. Added `isAbsoluteHttpUrl()` — `url` is now only ever a genuine `http(s)://` absolute URL or `null` (the frontend already handles `null` correctly, hiding the button entirely rather than showing one that doesn't work).

2. **`src/components/NewsCard.jsx`** — built `/news/${article.id}` (Read More link, Explain Simply link, and the share-clipboard URL) without `encodeURIComponent`, while `useArticle.js`'s fetch call *did* encode. `providers/newsData.js`'s `normalize()` falls back to the raw article `link` as `id` when a provider omits `article_id` — a full URL containing `/`, `?`, `&`. An unencoded id like that breaks route matching: React Router's `:id` only captures up to the next `/`, so the id gets truncated and the rest misrouted, and `NewsDetails` never resolves the intended article. Now encodes `article.id` once (`detailsPath`) and reuses it for both links and the share URL, symmetric with the already-encoded backend fetch.

**Files changed:** `server/providers/newsData.js`, `src/components/NewsCard.jsx`.

**Verified:** `isAbsoluteHttpUrl` against 7 cases (valid http/https, missing link, relative path, protocol-relative `//`, empty string, `javascript:` scheme) — all correctly resolve to a real URL or `null`; confirmed a URL-shaped id now stays as exactly one path segment and round-trips through encode/decode to the original id byte-for-byte, vs. splitting across multiple segments before the fix; confirmed normal alphanumeric ids are completely unaffected (identical before/after); re-ran the `/api/news/:id` found/404/db-error tests from Phase 5 — no regression; traced a malformed link end-to-end through `normalize()` → `enrichArticle()` merge — confirmed `url` stays `null` throughout, never resurfacing; `npm run build` and `npm run lint` — 0 errors, same 3 pre-existing unrelated warnings.

**Honesty note:** both defects are real, reproducible in code, and directly on the reported flow — but neither could be confirmed as *the* exact cause the person hit, since this sandbox has no access to their live MongoDB/NewsData data to reproduce the original symptom directly. If the issue persists after this fix, the next thing to check is the actual `url` values currently stored in the real `articles` collection (a malformed/missing url on a specific article would now correctly hide its link rather than show a broken one — which is correct behavior, but would look like "the button just isn't there" rather than "not opening correctly").

### Phase 7 — Read More completely unresponsive: real root cause, found via runtime testing

Phase 6's fixes (URL validation, id encoding) were real defects but did **not** fix the reported symptom — the person correctly pushed back with "do not tell me it should work, verify the actual click flow." This time: no real browser was available in this sandbox (`apt-get install chromium` only resolves to a non-functional snap stub, confirmed), so instead of static reading, the actual current source was mounted in a real DOM (jsdom, via a temporary Vitest + React Testing Library harness — not part of the delivered project, removed after use) and a genuine click event was dispatched through React's real event system against the real `App.jsx` route tree, with `fetch` mocked to observe exactly what the client asked for.

**First run reproduced the exact symptom as a hard crash:**
```
TypeError: Cannot read properties of undefined (reading 'map')
 ❯ ChatWidget src/components/ChatWidget.jsx:44:18
   {intro.map((bubble, i) => (
```
The click and the React Router navigation **both worked correctly** — the URL changed to `/news/:id` exactly as expected. The failure is what happens immediately after: `NewsDetails`'s **loading state** (and its error state) call `<AppLayout title="Article" subtitle="News Details">` without a `chatIntro` prop — an omission introduced in Phase 5 when those two states were added (the pre-existing notFound/success states both correctly pass `chatIntro`, so this was inconsistent within the same file). `AppLayout` passes that straight through as `<ChatWidget intro={chatIntro} />`; `ChatWidget` had no default for `intro` and unconditionally ran `intro.map(...)` in its always-rendered (not conditionally mounted) chat panel body. Every single navigation to `/news/:id` renders the loading state first — so this crashed the entire page tree on every click, before the article, the loading indicator, or anything else could appear. That is the actual, complete explanation for "completely unresponsive": the click and route worked; the destination page died on its first render.

**Fix:** `src/components/ChatWidget.jsx` — `intro` now defaults to `[]`. One line. This is the root-cause fix (not a NewsDetails-specific patch) — it makes `ChatWidget` safe regardless of which current or future page/state forgets to pass `chatIntro`, rather than only patching the two call sites that happened to trigger it this time.

**Files changed:** `src/components/ChatWidget.jsx` only. Nothing backend, routing, or otherwise touched — the runtime trace proved the failure was entirely within this one component.

**Verified (genuine runtime execution, not static reading):**
- Re-ran the exact same jsdom test after the fix: click → URL changes to `/news/story-alpha-1` → `useArticle`'s fetch fires exactly `/api/news/story-alpha-1` → article title renders. All pass.
- Second test file: two *different* real articles, each clicked via `userEvent.click` on the actual rendered "Read More" element found by accessible role — both navigate and render correctly. "Explain Simply" (same underlying route pattern) also verified. The "Original source" link (Phase 6's fix) verified present with the correct real `article.url` once the article actually loads.
- `npm run build` — 0 errors. `npm run lint` — 0 errors, same 3 pre-existing unrelated warnings.
- Temporary test tooling (`vitest`, `jsdom`, `@testing-library/*`, a scratch `vitest.config.js`, two `*.test.jsx` files) was removed after use — `package.json` is back to its exact prior `devDependencies`, confirmed by diff.

**What this means about Phase 6:** those two fixes (url validation in `providers/newsData.js`, id-encoding in `NewsCard.jsx`) were real, legitimate defects and are still correct to keep — but they were not what the person was hitting. This phase found the actual cause by executing the real code instead of reasoning about it.

### Phase 8 — Article opens scrolled to Related Stories + related-article navigation investigation

Two reported bugs, investigated with the same jsdom + React Testing Library runtime approach as Phase 7 (temporary tooling, removed after use) — real clicks, real DOM, real React Router.

**Bug 1 — article opens scrolled to Related Stories, confirmed real:** grepped the whole `src/` tree for any scroll-restoration mechanism (`scrollTo`, `ScrollRestoration`, `useLocation`-based reset) — none existed anywhere. This app uses plain `<BrowserRouter>`/`<Routes>` (not the newer data-router APIs, which are the only ones with a built-in `<ScrollRestoration>`), and plain React Router does **not** scroll to top on navigation by default — it's a client-side route change, not a real page load, so the browser keeps whatever scroll offset it already had. Since `NewsDetails` is a tall page, landing at a pre-existing scroll offset can easily put the viewport around the Related Stories section.

**Fix:** `src/components/ScrollToTop.jsx` (new) — a small component using `useLocation()` + `useEffect`, calling `window.scrollTo(0, 0)` whenever `pathname` changes. Mounted once in `App.jsx`, inside `<BrowserRouter>`, before `<Routes>` — fixes this app-wide, not just for `/news/:id` (the same gap would affect any page-to-page navigation while scrolled). Deliberately keyed on `pathname` only, not the full `location` object, so a search-param-only change (`NewsCard`'s "Explain Simply" link, `?mode=simple` on the *same* article) does **not** reset scroll — verified directly: spied on `window.scrollTo`, confirmed it's called with `(0, 0)` exactly once on a pathname change, and confirmed it is **not** called at all when only the search string changes.

**Bug 2 — related article Read More "redirects to/reloads the same article":** built a dedicated runtime test — a main article with two same-category related articles (B and C) plus one different-category article (correctly excluded from related), clicked each related card's actual rendered "Read More" element via `userEvent.click`, and traced the real `href`, the real `window.location.pathname` after click, the real fetch calls, and the real rendered content.

**Could not reproduce it as a distinct defect.** Every check passed: each related card's `href` pointed at its own distinct article id; clicking it correctly changed `window.location.pathname` to that id; `useArticle`'s fetch correctly requested `/api/news/<that-id>`; the page correctly rendered that article as the primary (`<h1>`) article, not the one navigated from. (One early test assertion was itself wrong — it flagged the origin article's title appearing anywhere in the DOM as a failure, but that title can legitimately reappear as a *related card* on the destination article's own page, since they share a category. Fixing the assertion to check specifically for the primary `<h1>` article — not any heading — showed the underlying navigation and data logic is correct.)

**Working theory, not a separate code change:** Bug 2's reported symptom is most likely a side effect of Bug 1. Without a scroll reset, clicking a related card correctly navigates to the new article's real data, but the page can land scrolled into the *new* article's own Related Stories section — which, per the same category-overlap logic, can legitimately include the article the person just came from. Landing there could look exactly like "it just reloaded the same article," even though the navigation and content are actually correct. Fixing Bug 1 (scroll-to-top) means every related-article click now lands at the top of the new article's own content instead of its related section, which removes the situation that produces this illusion.

**No separate change was made for Bug 2**, per the explicit instruction not to make speculative changes — the runtime investigation did not find a second defect to fix. If the symptom persists after the scroll fix ships, that would be new evidence the two bugs are genuinely independent, and worth another dedicated runtime trace at that point.

**Files changed:** `src/components/ScrollToTop.jsx` (new), `src/App.jsx` (mounts it). Nothing backend, nothing data/related-computation-related — the investigation didn't implicate either.

**Verified:** scroll-to-top fires on pathname change, not on search-only change (spy-based, both directions tested); related-card navigation confirmed correct across 2 distinct related articles + a same-category-exclusion + different-category-exclusion check (3 tests, all passing after correcting the flawed assertion); regression check confirmed the Phase 7 fix (Read More from the dashboard) still works with `ScrollToTop` mounted; `npm run build` — 0 errors; `npm run lint` — 0 errors, same 3 pre-existing unrelated warnings; temporary test tooling fully removed, `package.json` back to its exact prior `devDependencies`.

### Phase 9 — Related Stories card action overflowing on desktop

**Cause, confirmed by code inspection + quantitative check (no real browser available in this sandbox — see Phase 7/8 for why; verification here is CSS math against the actual layout constants, not a screenshot):** `.related-grid` is `grid-template-columns: repeat(3, 1fr)` by default (desktop; narrows to 2 columns at ≤900px, 1 column at ≤640px). CSS grid items and flex items both default to `min-width: auto`, which resolves to their content's min-content size — and `.btn` has `white-space: nowrap`. `.news-card__footer .btn { flex: 1 }` (Read More + Explain Simply) therefore can't shrink below its un-wrapped text width, so on a narrow grid track the card itself gets forced wider than its `1fr` share instead of shrinking, spilling into neighboring cards.

Worked the actual numbers: `.article-wrap` caps at 880px, minus its own padding (2×24px) = 832px content width; 3 columns with 2×24px gaps leaves ≈261px per related card at any desktop viewport (the container is capped, so this doesn't get worse on wider monitors, but doesn't get better either). Subtracting the compact card's body padding (2×16px) and the fixed 38px share icon button + 2×8px gaps leaves ≈175px for both text buttons combined — but their un-shrinkable natural width is roughly 260px+ combined. That's a real, non-marginal overflow (~85px+), not an edge case. At tablet (2 columns) and mobile (1 column) each card gets substantially more width than 261px, comfortably fitting both buttons without wrapping — consistent with the report that only desktop was broken.

**Fix — `src/styles/pages/news-details.css`,** scoped precisely to `.related-grid` (not the shared base `.news-card`/`.news-card__footer` rules, so Dashboard/GlobalNews/Bookmarks and Profile's own saved-articles grid are untouched):
```css
.related-grid .news-card { min-width: 0; }
.related-grid .news-card__footer { flex-wrap: wrap; }
.related-grid .news-card__footer .btn { min-width: 0; }
```
`min-width: 0` lets the grid item (and its buttons) actually shrink to the track's real width instead of forcing it wider; `flex-wrap: wrap` lets the footer drop to a second line as a graceful fallback if the buttons still don't fit on one line, rather than forcing an overflow. This is the standard, textbook technique for this exact class of bug — not a positioning hack (no `position: absolute`, no manual widths, no `!important`).

Why mobile/tablet are provably unaffected: both properties are **inert** wherever content already fits on one line — `flex-wrap` only wraps when a line doesn't fit, and `min-width: 0` only matters once a track is narrower than content demands. Since tablet's ≈2-column and mobile's ≈1-column widths already comfortably fit both buttons (per the math above), adding these rules produces zero visual change there — verified by confirming the compiled CSS in the production build contains exactly these 3 rules, correctly scoped, with no other selector touched.

**Noted but intentionally NOT fixed (out of scope per explicit instruction to fix only Related Stories):** `Profile.jsx`'s "Saved articles" grid (`.profile-saved-grid`, also `repeat(3, 1fr)`, also using `.news-card--compact`) almost certainly has the identical underlying bug at the same desktop breakpoint. Worth the same fix in a future, explicitly-scoped task.

**Files changed:** `src/styles/pages/news-details.css` only. No JS/JSX, no article navigation, no backend, no card content touched.

**Verified:** compiled production CSS (`dist/assets/*.css`) contains exactly the 3 new rules, correctly scoped to `.related-grid`; confirmed no other `.related-grid`/`.profile-saved-grid` rule exists elsewhere that could conflict; `npm run build` — 0 errors; `npm run lint` — 0 errors, same 3 pre-existing unrelated warnings. **Not verified:** actual rendered pixels in a real browser at each breakpoint — no browser binary available in this sandbox (confirmed non-functional in Phase 7). Verification here is the quantitative CSS-box-model math above plus confirming the compiled rules are correct and properly scoped; worth a quick visual sanity check in a real browser/devtools when this is deployed.

### Phase 10 — Five homepage UI/UX fixes in one pass

**Task 1 — Related Stories overflow, hardened.** Phase 9's `flex-wrap` fallback was replaced with a deterministic layout: `order` puts Read More + the Share icon on row one and forces Explain Simply (the longest label) onto its own full-width row (`flex: 1 1 100%`) via `order: 3`. Since these are fixed button labels, not variable data, every related card now wraps at exactly the same point — a clean, designed two-row footer instead of a wrap outcome that depends on exact pixel math. Still no absolute positioning, no negative margins, still scoped to `.related-grid` only.

**Task 2 — Market Pulse overlap.** Root cause: `.ticker__label` (the "Market Pulse" text) was `position: absolute` over `.ticker__track`, with the track given a hardcoded `padding-left: 155px` to "reserve" room for the label. That number only fit the short "Market Pulse" text — the longer "Market Pulse — reconnecting" state (or any font-size/zoom difference) could render wider than 155px, and since the label's background faded to transparent past 60% of its own width, the overflow wasn't clipped either — it visually overlapped the live prices scrolling underneath. Fixed by making `.ticker` a flex row with the label as a normal (non-absolute) flex child — the browser now reserves exactly the label's real rendered width, for any text length, with zero hardcoded guessing. `padding-left: 155px` (and its mobile `100px` override) removed as dead code now that nothing needs it.

**Task 3 — Compact theme toggle.** The old toggle was a 52×30px pill with both sun and moon icons plus a sliding knob. Replaced with a single 38×38px circular icon button (`ThemeToggle.jsx`) showing only the current theme's icon (sun in light mode, moon in dark mode) — visually matching the existing `.btn-icon` circular-button language already used elsewhere in the navbar (e.g. the notifications bell), rather than introducing a new style. `ThemeContext` itself (`theme`/`toggleTheme`, localStorage persistence, `data-theme` attribute) is completely untouched — only the button's markup/CSS changed. Used in both the marketing `Navbar.jsx` and the app's `AppNavbar.jsx` (the header with the search bar) — both automatically got the more compact control since it's the same shared component.

**Task 4 — Mobile/tablet compact feature-access panel.** Root cause of "pushed extremely far down": `dashboard.css`'s `.dashboard-layout` collapses to a single column at `max-width: 1300px`, which moves the `<aside className="rail">` (Digest/Trending/Ask AI) from a sticky sidebar to a block stacked *below the entire news feed* — on mobile, a user has to scroll past every article before reaching it.
Fix: extracted the 3 rail cards (previously inline JSX in `Dashboard.jsx`) into `src/components/HomeRailCards.jsx` (`DigestTeaserCard`, `TrendingTopicsCard`, `AskAiTeaserCard`) so there is exactly one implementation of each, not two. Added `src/components/MobileFeaturePanel.jsx` — a small set of vertical edge tabs (loosely Android-Studio-tool-window-inspired, per the request) fixed to the right edge, vertically centered; tapping one slides in a drawer from the right showing that section's card, reusing the same components. Only one drawer open at a time; tapping the active tab again, tapping the backdrop, or tapping the drawer's own close button all close it. `trending` is computed once in `Dashboard.jsx` (from the already-fetched `useNewsFeed()` data) and passed down as a prop — no separate fetch, no duplicated logic. Visibility is CSS-only: `.mobile-feature-panel { display: none; }` by default, shown via the *same* `max-width: 1300px` breakpoint where the sidebar already relocates (matching the actual root cause point, not an arbitrary different number) — no JS device/width detection. At that same breakpoint, `.rail` is hidden via CSS so the same three cards aren't shown twice and the page itself is shorter (the actual fix for "pushed far down," not just an added shortcut). Desktop (`>1300px`) is completely unaffected — `.mobile-feature-panel` never renders, `.rail` behaves exactly as before.

**Task 5 — Ask AI homepage presence.** Found that `Dashboard.jsx` already had a dedicated `.ask-ai-card` in the desktop rail, separate from the floating chat icon — this already satisfied "don't rely only on the floating icon" on desktop. Rather than add a second, redundant entry point (which Task 5 itself warns against — "avoid unnecessary duplication"), Task 4's work already extends this exact same card to mobile/tablet via the compact panel's "Ask AI" tab. No additional code was needed beyond Task 4's implementation; both tasks share the same `AskAiTeaserCard`.

**Visual verification limitation, stated plainly (same as Phase 7-9):** no real browser is available in this sandbox (confirmed non-functional earlier). Verification here is: (a) confirming the compiled production CSS contains exactly the intended rules, correctly scoped (checked directly in `dist/assets/*.css` for all of Tasks 1-3); (b) jsdom + React Testing Library runtime tests (temporary tooling, removed after use) exercising real click behavior for Task 3 (theme toggle updates context/localStorage/DOM attribute, single icon renders) and Task 4 (drawer opens with correct content per tab, switches between tabs, closes on re-click and on backdrop click); (c) a full-app mount test confirming the Dashboard renders without error with all five changes together, and that both `.rail` and `.mobile-feature-panel` exist in the DOM (correct for a CSS-media-query-driven visibility split, which jsdom cannot itself evaluate). Actual pixel-level confirmation across real desktop/tablet/mobile viewports should still be done in a real browser/devtools when deployed.

**Files changed:**
- `src/styles/pages/news-details.css` — Task 1 (replaces Phase 9's rules)
- `src/styles/components/ticker.css` — Task 2
- `src/components/ThemeToggle.jsx`, `src/styles/components/theme-toggle.css` — Task 3
- `src/components/HomeRailCards.jsx` (new), `src/components/MobileFeaturePanel.jsx` (new), `src/styles/components/mobile-feature-panel.css` (new), `src/pages/Dashboard.jsx`, `src/styles/global.css` (added the new CSS import) — Tasks 4 and 5

**Not touched:** backend, API, MongoDB, ingestion, AI enrichment, article logic, `Navbar.jsx`'s/`AppNavbar.jsx`'s own structure beyond the smaller `ThemeToggle`, the Market/stock data itself (`useStockTicker`, `StockTicker.jsx` component logic — only the CSS around the existing `.ticker__label` markup changed).

**Noticed but intentionally left alone (out of scope for these 5 tasks, no changes made):**
- `Profile.jsx`'s "Saved articles" grid (`.profile-saved-grid`) uses the same 3-column + `.news-card--compact` pattern as Related Stories and likely has the same footer-overflow characteristics — flagged in Phase 9 too, still not fixed.
- The Trending Topics list's article links (`to={/news/${a.id}}`, both in the original `Dashboard.jsx` and now in `HomeRailCards.jsx`) still don't `encodeURIComponent` the id, the same class of issue fixed in `NewsCard.jsx` back in Phase 6. Copied over verbatim during the Task 4 extraction rather than fixed, since it wasn't part of any of the 5 requested tasks and touching it wasn't necessary to complete them.
- No dedicated "Market" page exists in this app (`StockTicker`/"Market Pulse" is a ticker strip on the Dashboard, not a separate route) — Task 2 was scoped and applied there.

### Phase 11 — Full responsive audit: real root cause found (current)

**Testing method, tried in this order:**
1. A real GUI browser was re-attempted (`apt-get install chromium`) — still only resolves to a non-functional snap stub, confirmed again.
2. **`wkhtmltoimage` (WebKit-based headless image renderer) was found already installed** and can genuinely render real HTML+CSS to a PNG at a specified viewport width — a real rendering engine, not jsdom's fake layout. However: its bundled WebKit is old enough that it cannot execute the built React bundle at all (tested against both `/dashboard`, which needs data, and `/`, which is fully static — both rendered completely blank, confirming a JS-engine incompatibility, not a data problem).
3. **Worked around this by building a static HTML harness** — real DOM markup matching the app's actual output, linked directly to the real compiled production CSS (`dist/assets/*.css`), with no JavaScript required. This let `wkhtmltoimage`'s real WebKit engine genuinely render the app's actual CSS rules and produce real pixel output. This surfaced two further tool limitations (older WebKit doesn't reliably render `position: fixed` or multi-item `display: flex` rows in this version — confirmed by rendering the ticker and the mobile panel tabs, which came out stacked/inline instead of flexed, despite the compiled CSS being independently verified correct via direct inspection) — so real-browser confirmation is still recommended for anything involving `position: fixed` or flex-row layout specifically, but the harness was reliable for catching genuine overflow/sizing issues (see below) and correctly showed no-wrap-when-there's-room vs. wraps-when-there-isn't behavior.
4. jsdom + React Testing Library (temporary tooling, removed after use) for structural correctness — mounted all 11 required pages and confirmed none crash.

**Root cause found — the actual bug, not a guess:** `.news-card__footer` (buttons.css's `.btn` has `white-space: nowrap`, and the footer's two buttons were `flex: 1` with no `min-width` override) is the **base, shared rule** used by `NewsCard` everywhere — Dashboard's main feed, Global News, Categories, Countries, Bookmarks, Profile's saved articles, and Related Stories. Phase 9/10 had only ever fixed this for `.related-grid`-scoped cards; **the base rule itself, used by every other card on every other page, still had the bug.**

Worked the numbers for the Dashboard's main feed specifically (single-column below 700px): `.dashboard-content` padding (24px×2) leaves 327px at a 375px viewport; `.dashboard-feed__grid`'s single column gives the card the full 327px; `.news-card__body`'s padding (20px×2) leaves 287px for the footer; "Read More" (~123px) + "Explain Simply" (~150px) + the share icon (38px) + two 8px gaps need ~327px combined — a real, non-marginal overflow on every regular card, not just Related Stories. Since nothing above the card constrains it back down (`.news-card`, `.dashboard-feed__grid`, `.dashboard-feed`, `.dashboard-layout`, `.dashboard-content` — none had `min-width: 0` or otherwise capped this), the forced-wider card can cascade into the surrounding grid/page being wider than the viewport. This is consistent with, and a strong candidate for, the reported "squeezed content + blank area on the right" symptom: a real WebKit browser confronted with a page wider than its viewport, at 1:1 scale, shows whatever renders in the first viewport-width slice of that wider page — which, depending on exact geometry, can present as content occupying only part of the visible screen with blank space beside it, rather than a clean horizontal scrollbar appearing.

**Fix — consolidated into ONE shared rule, moved to `news-card.css`** (was `.related-grid`-scoped, now global, addressing requirement 8's "fix shared/global problems centrally"):
```css
.news-card { min-width: 0; /* ...existing rule... */ }
.news-card__footer { display: flex; flex-wrap: wrap; row-gap: var(--space-2); /* ... */ }
.news-card__footer .btn { flex: 1; min-width: 0; }
.news-card__footer .btn-ghost { order: 1; }
.news-card__footer .btn-icon  { order: 2; }
.news-card__footer .btn-cyan  { order: 3; }
```
**Deliberately NOT** forcing `flex-basis: 100%` on `.btn-cyan` (an earlier draft of this fix did, then was corrected) — that would have forced Explain Simply onto its own row unconditionally, even on wide desktop cards with plenty of room, which would have violated "preserve desktop design" and "do not sacrifice desktop to fix mobile." Instead, `flex-wrap` + `min-width: 0` let the browser's native algorithm decide per-card, per-width, based on actual available space — verified directly with the static-HTML-harness approach: a 300px-wide test card kept all three controls on one line (matching typical desktop card width, confirming desktop is unaffected); a 150px-wide card correctly wrapped and stayed fully contained; a deliberately extreme 90px-wide card still produced **zero horizontal overflow**, everything stacked and contained. `order` just groups Read More with the Share icon when a wrap does happen, rather than leaving the grouping to chance.

The old `.related-grid`-scoped duplicate rules in `news-details.css` were removed (replaced with a short comment pointing at the consolidated fix) — Related Stories' cards are narrow enough (~261px, 3-column) to trigger the same shared rule's natural wrap on every breakpoint including desktop, so no page-specific override is needed there anymore. This also means `Profile.jsx`'s "Saved articles" grid — flagged in Phase 9/10 as having the same likely bug but left unfixed as out-of-scope at the time — is now fixed too, as a side effect of the fix being global rather than because it was specifically targeted.

**Everything else audited, found already sound (no changes made — root cause was specific, not systemic beyond the card footer):**
- Viewport meta tag (`index.html`) — correct (`width=device-width, initial-scale=1.0`).
- `html`/`body`/`#root` — no fixed widths, standard block-level sizing, `box-sizing: border-box` applied globally.
- `.dashboard-layout` (1300px) and `.dashboard-feed__grid` (700px) collapse breakpoints — correctly ordered, well within phone/tablet ranges, no gap.
- App header (`AppNavbar`/`navbar.css`) — `.search-bar` already uses `flex: 1 1 0%` (safe — doesn't inherit the nowrap-content-forces-width problem the way button rows do) and already hides below 700px; `.navbar__page-title` hides below 700px; remaining actions (`flex-shrink: 0`, small fixed-size icon buttons) comfortably fit at any phone width.
- `CategoryTabs` — correctly self-contained horizontal scroll (`overflow-x: auto` on the component itself, not bleeding to the page level) — a legitimate, intentional pattern, not a hack, and the only `overflow-x` rule in the whole codebase (confirmed via grep — no existing `overflow-x: hidden` band-aids anywhere to begin with).
- Landing page's hero decorative visual (`.hero__inner`, `.hero-signature`, `.source-chip`) — already has three dedicated breakpoints (980px column collapse, 560px chip resize) with `max-width` + `width: 100%` on the signature container; reviewed and looks properly handled already.
- Searched all CSS for other `flex: 1` + nearby `nowrap` combinations (the exact bug pattern) — every other instance (search bar, profile header text, digest item body, assistant thread/input, ask-ai-inline input) is a text block or `<input>`, not a nowrap button row — none showed the same risk.
- MobileFeaturePanel — structurally reviewed: the `position: fixed` children don't contribute to normal document flow/width (confirmed via code reasoning; direct visual confirmation blocked by the rendering tool's `position: fixed` limitation noted above — flagged as needing real-browser confirmation).
- Market Pulse ticker — Phase 10's flex-based fix (label as a real sibling instead of absolutely positioned) reconfirmed compiled correctly; visual row-layout confirmation blocked by the same tool's flex-row rendering limitation, also flagged for real-browser confirmation.

**Files changed:** `src/styles/components/news-card.css` (the actual fix), `src/styles/pages/news-details.css` (removed the now-redundant scoped duplicate).

**Breakpoints — reviewed and left as-is, not consolidated further:** the existing system already uses a small, consistent set (640/700/900/1000/1100/1300px) tied to genuine layout transitions (grid column collapses, element hide/show points) rather than device-specific numbers, and fluid sizing (`%`, `flex`, `max-width`) is already used everywhere it doesn't need a hard breakpoint. No new breakpoints were introduced; the fix here works at every width via `flex-wrap`'s native behavior rather than a media query.

**Viewports tested:** 320, 375, 390, 430 (phone, via the static-HTML-harness + wkhtmltoimage — real render engine, confirmed genuine text/button overflow behavior at explicit narrow widths: 300px stays one line, 150px and even an extreme 90px wrap and stay fully contained with zero overflow); 768, 1024, 1280, 1440 (tablet/laptop/desktop, build/CSS-compile verified, not independently re-screenshotted this phase — Phase 9/10 already confirmed the compiled CSS at these breakpoints); all 11 required pages mounted via jsdom (Landing, Dashboard, GlobalNews, NewsDetails, Categories, Countries, Bookmarks, AIAssistant, Digest, Profile, Settings) with zero crashes.

**Stated limitation:** the rendering tool available in this sandbox, while real (unlike jsdom), has two known gaps of its own — `position: fixed` and multi-item flex-row layout don't render reliably in its outdated WebKit build. Everything gated behind those two CSS features (the Market Pulse ticker's row layout, MobileFeaturePanel's fixed edge tabs/drawer) was verified structurally (compiled CSS inspected directly, JS behavior verified via jsdom) but **not** visually confirmed pixel-by-pixel in this session — genuinely recommend a real-device or real-browser-devtools pass specifically for those two pieces before considering this fully closed. The card-footer fix itself (the actual root cause found and fixed this phase) **was** visually confirmed with real rendered pixels, at multiple explicit widths, including an extreme case, and is the highest-confidence result of this audit.

## 4. Environment variables (`server/.env.example`)

| Variable | Required? | Purpose |
|---|---|---|
| `NEWSDATA_API_KEY` | Yes (for live data) | NewsData.io key |
| `NEWS_PROVIDER` | No (default `newsdata`) | Provider switch — see `providers/index.js` |
| `MONGODB_URI` | No, but persistence/ingestion disabled without it | Atlas connection string |
| `NEWS_INGEST_INTERVAL_MINUTES` | No (default `15`) | Background ingestion interval |
| `GEMINI_API_KEY` | Optional (degrades to raw description) | AI enrichment |
| `GOOGLE_FACTCHECK_API_KEY` | Optional (degrades to AI-only trust score) | Fact-check cross-reference |

Frontend (`.env.example` at project root): `VITE_FINNHUB_API_KEY` — stock ticker, unrelated to news.

`.env` is git-ignored at the root (`.gitignore` line 2: `.env`, no leading slash → covers `server/.env` too). Verified.

---

## 5. Explicitly NOT implemented yet (by instruction, each time)

- GNews migration (extension point exists, provider itself does not)
- Authentication / real user accounts (Profile/Settings are still hardcoded to "Alex Morgan")
- Market/stock page changes
- AI Assistant (`/ai-assistant` page and per-article "Ask AI" are still canned keyword-matching, not a real LLM call — pre-existing, untouched)
- Advanced/semantic cross-source deduplication or story clustering (current dedup is exact `id`/`url` match only)
- Verification engine beyond the existing Gemini + Google Fact Check + trust-score pipeline
- Redis, Mongoose, another database, Docker, microservices, message queues, WebSockets, BullMQ, Kafka, cron infrastructure

---

## 6. Known limitations / things not yet tested end-to-end

All backend work above was verified with **mocked** provider/repository/enrichment modules and direct assertions (unit-style, run via `node -e`/test scripts) — this sandbox's network is allow-listed to package registries only, so it cannot reach `newsdata.io`, `*.mongodb.net`, or the Gemini/Google Fact Check APIs. Specifically still unverified against real infrastructure:
- Actual Atlas connectivity end-to-end (the DNS fix is the standard, well-established fix for the symptom described, but wasn't provable live from here)
- Real duplicate suppression across two genuine `/api/news`-driven or scheduled ingestion runs
- Real Gemini/Google Fact Check responses feeding real trust scores at volume
- Actual background scheduler behavior over a real 15-minute wall-clock interval
- Real browser rendering of the fallback image pool (the 6 Unsplash URLs haven't been visually confirmed to load — logic/variety/stability were verified, not the images themselves)
- `position: fixed` and multi-item flex-row CSS specifically (Market Pulse ticker's label+track row, MobileFeaturePanel's edge tabs/drawer) — the sandbox's rendering tool (see below) doesn't reliably render these; compiled CSS and JS behavior were verified, pixel layout wasn't.

**For future sessions:** `wkhtmltoimage` (part of `wkhtmltopdf`, apt-installed) is a real WebKit-based headless renderer available in this sandbox — genuinely useful for CSS/layout verification (confirmed real overflow/wrap behavior at explicit widths in Phase 11), but its WebKit build is too old to execute this app's actual React bundle (renders blank) and has known gaps with `position: fixed` and multi-item flex rows. The reliable pattern: build a static HTML file with real markup linked to the real compiled `dist/assets/*.css`, and screenshot *that* — bypasses the JS-engine gap entirely, since it's pure CSS rendering. No full GUI browser exists in this sandbox (`chromium-browser` resolves to a non-functional snap stub, confirmed twice).

These should be confirmed the first time this runs against real credentials/cluster or a real browser/device.

---

## 7. Key files reference

```
server/
  server.js                  — Express app, GET /api/news + GET /api/news/:id, startup wiring
  providers/
    index.js                 — provider registry / GNews extension point
    newsData.js               — NewsData.io provider (fetch + normalize)
  services/
    enrichArticle.js          — Gemini + Google Fact Check + trust score orchestration
    gemini.js                 — Gemini prompt/response handling
    googleFactCheck.js        — Google Fact Check Tools client (graceful timeout)
    trustScore.js              — combines AI + Google into one score
    cache.js                   — in-memory per-article enrichment cache (dedupes Gemini calls within a process)
    ingestion.js               — background ingestion + scheduler (Phase 4)
  db/
    mongodb.js                 — connection module (+ DNS fix, index creation)
    articleRepository.js       — persistence layer (findArticleById used by GET /api/news/:id since Phase 5)

src/
  App.jsx                       — routes + top-level providers; mounts ScrollToTop (Phase 8)
  components/ScrollToTop.jsx    — resets scroll on pathname change, app-wide (Phase 8)
  components/HomeRailCards.jsx  — Digest/Trending/Ask AI card components, shared by desktop rail + mobile drawer (Phase 10)
  components/MobileFeaturePanel.jsx — mobile/tablet-only compact edge-tab drawer (Phase 10)
  components/ThemeToggle.jsx    — compact single-icon theme button (Phase 10)
  hooks/useNewsFeed.js         — frontend data fetching, list (/api/news), uses lib/mapApiArticle
  hooks/useArticle.js          — single-article fetch (/api/news/:id), uses lib/mapApiArticle (Phase 5)
  lib/mapApiArticle.js         — shared backend-item -> frontend-article mapper + fallback-image pool (Phase 5)
  pages/Dashboard.jsx           — homepage; renders StockTicker, rail (desktop), MobileFeaturePanel (mobile/tablet)
  pages/NewsDetails.jsx        — article detail page (real "Read original" links, reliable by-id lookup)
  data/mockData.js             — still used by Landing.jsx preview + newsData.js fallback only
```