# NextTech Daily — React

A React conversion of the original NextTech Daily HTML/CSS/JS prototype
(earlier internally called "NewsMind AI" during development — renamed back
to the project's original name). Same design system, same pages, now built
with React Router, component state, and context — plus live news/stock
data wired in properly.

## Stack

- **Frontend:** Vite + React 19, React Router, `lucide-react` for icons
- **Backend:** Express (in `server/`), proxying [newsdata.io](https://newsdata.io)
  so its key never reaches the browser, plus a real AI enrichment pipeline
  (see below)
- **Styling:** the original hand-written CSS design system, untouched —
  ported into `src/styles/`, one `global.css` entry point

## AI + fact-check pipeline

Every article the backend fetches from newsdata.io goes through this before
it's ever sent to the frontend:

```
newsdata.io  ─▶  Gemini                    ─▶  Google Fact Check Tools  ─▶  combined
 (raw feed)      categorize + summarize +       (real published fact-       trust score
                 simplify + sentiment +          checks, if any exist        + AI Summary
                 AI fact-check opinion           for this headline)          + category
```

- **`server/services/gemini.js`** — one Gemini call per article. Returns its
  category (mapped to the app's real categories: world/ai/tech/business/
  science/health/sports/politics/climate), a 2-sentence AI Summary, an
  "Explain Like I'm 15" version, a sentiment score, and an AI fact-check
  opinion (verdict + 0-100 confidence + one-line reasoning).
- **`server/services/googleFactCheck.js`** — searches Google's Fact Check
  Tools index for real, published fact-checks matching the headline. Not
  every story has one — this is normal, most day-to-day news isn't
  fact-checked yet — in which case the trust score falls back to AI-only.
- **`server/services/trustScore.js`** — combines the two: 60% Google / 40%
  AI when a Google match exists, 100% AI when it doesn't. Shown as the
  green/gray/red "Verified / Likely Accurate / Unverified / Disputed"
  badge on every live article.
- **`server/services/cache.js`** — enrichment is cached per article id
  (in-memory), so the same story seen on a later poll isn't reprocessed —
  keeps you well within both APIs' free-tier limits.
- Every step degrades gracefully: no API key configured, a request fails,
  bad JSON back from the model — the article falls back to its raw
  description with an "Unverified" badge rather than breaking the feed.
  **Only live/API articles carry a trust badge** — the curated mock
  articles were never run through the pipeline and intentionally show none.

## Project structure

```
src/
  components/   Reusable UI: Navbar, Sidebar, NewsCard, TrustBadge, etc.
  pages/        Landing, Dashboard, NewsDetails, Profile — one per route
  context/      Theme, Bookmarks, Toast (React Context + localStorage)
  hooks/        useNewsFeed (live + enriched news), usePaginatedNews
  data/         Mock article/stock seed data
  lib/          Small utilities (timeAgo, debounce, clamp)
  styles/       The original CSS design system, imported via global.css
server/
  server.js     Express entry point — /api/news fetches + enriches
  services/     gemini.js, googleFactCheck.js, trustScore.js, cache.js,
                enrichArticle.js (orchestrates the pipeline above)
```

## Running it

**1. Backend** (in one terminal):
```bash
cd server
npm install
npm start          # runs on http://localhost:5000
```
`server/.env` needs three keys — see `server/.env.example` for where to get
each one free:
- `NEWSDATA_API_KEY` — already filled in from the original project
- `GEMINI_API_KEY` — get a free key (no card) at https://aistudio.google.com/apikey
- `GOOGLE_FACTCHECK_API_KEY` — optional; without it, trust scores are
  AI-only. Enable the API and create a key at
  https://console.cloud.google.com/apis/library/factchecktools.googleapis.com

**2. Frontend** (in another terminal):
```bash
npm install
npm run dev         # runs on http://localhost:5173, proxies /api to :5000
```

Open http://localhost:5173. The frontend `.env` only needs the Supabase keys
(`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`) for auth and saved
articles, plus an optional `VITE_CONTACT_EMAIL` — see the root `.env.example`.

## What changed vs. the original vanilla JS version

- **Real AI, not static text.** The original `aiSummary`/`aiSimple`/
  `sentiment` fields were hand-written strings sitting in `mockData.js` —
  nothing generated them. Live articles now get genuinely AI-generated
  summaries, simplified explanations, sentiment, and category from Gemini.
- **Real fact-checking**, cross-referenced against Google's actual
  published fact-check database, not simulated.
- **Live news no longer replaces your curated mock data** — the original
  `news-api.js` overwrote the entire article list (losing all
  trending/category tags) on every load. The React version merges live
  results into the mock set instead.
- **Toasts actually work now.** The original called `window.showToast(...)`
  for bookmark/share feedback, but `toast.js` was never built — so nothing
  happened. There's now a real toast notification.
- **"Explain Simply"** on each card now genuinely opens the article with the
  simplified AI explanation pre-selected, instead of a dead modal hook.
- **CORS is wired up** on the Express server (the `cors` package was already
  a dependency but never actually used).
- **Sidebar is a toggleable off-canvas drawer at every screen size** now
  (hidden by default, opened via the hamburger button) — it used to be
  permanently docked open on desktop.
- **Feed-first home page.** Dropped the "Good evening, Alex" welcome/stat-
  chip header from the main page so it opens straight into the feed, like
  Instagram's home tab. Account info moved to its own `/profile` page.

## Notes for your viva / report

- State is managed with React hooks + Context (no Redux) — appropriate for
  an app this size, and easy to explain.
- `lucide-react`'s `DynamicIcon` lets the mock data keep using plain string
  icon names (`"brain-circuit"`) exactly like the original `data-lucide`
  attributes, so `mockData.js` needed almost no changes.
- All third-party news/AI/market API keys stay **server-side** (in
  `server/.env`), which is the safer pattern — nothing sensitive is embedded
  in the browser bundle. The frontend only carries Supabase's publishable
  ("anon") key, which is safe to ship and is guarded by row-level security.
- **Be upfront about the mock articles in your demo/report.** The curated
  "trending" articles (chip alliance, quantum processor, etc.) are
  fictional and were never fact-checked — that's intentional (they exist
  so the app has rich content even with the API off), but they should be
  described as sample/demo content, not real news, if you're asked.
- The Gemini and Google Fact Check calls were built against their
  documented REST APIs but couldn't be live-tested in the environment this
  was built in (no outbound network access to Google's APIs there) — test
  end-to-end with your own keys before your demo.
