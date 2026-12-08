<div align="center">

<img src="src/assets/brand/logo-full.png" alt="NextTech Daily logo" width="180" />

# NextTech Daily

### AI-assisted news and market intelligence platform

Fresh headlines, plain-language summaries, trust signals and market context in one place.

![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-000000?style=for-the-badge&logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-47A248?style=for-the-badge&logo=mongodb&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Auth-3FCF8E?style=for-the-badge&logo=supabase&logoColor=black)
![FastAPI](https://img.shields.io/badge/FastAPI-Sidecar-009688?style=for-the-badge&logo=fastapi&logoColor=white)

[Features](#-features) • [Architecture](#-architecture) • [AI pipeline](#-ai-enrichment-pipeline) • [Quick start](#-quick-start) • [API](#-api-reference)

</div>

---

## ✨ Features

| | Feature | What you get |
|:-:|---|---|
| 📰 | **Live news feed** | India and worldwide coverage, collected in the background |
| 🧠 | **AI briefings** | Summary, "explain simply", sentiment and context for each story |
| 🛡️ | **Trust score** | AI assessment, combined with published fact-checks when a match exists |
| 💬 | **AI assistant** | Ask about the news, or about the article you are reading |
| 📈 | **Market page** | Indian indices and tech stocks, US tech stocks, and related news |
| 🔎 | **Explore** | Search, categories, countries and a digest view |
| 🔖 | **Accounts** | Sign-up, password reset, bookmarks and notification preferences |
| 🌗 | **Responsive UI** | Light and dark themes, with a mobile tab bar |

**Categories:** `World` `AI` `Tech` `Business` `Science` `Health` `Sports` `Politics` `Climate`

---

## 🏗 Architecture

```mermaid
flowchart LR
    U([👤 Reader]) --> FE["⚛️ React + Vite"]
    FE -- "/api" --> API["🟢 Express API"]
    FE -- "auth, bookmarks, preferences" --> SB[("Supabase")]

    API <--> DB[("🍃 MongoDB Atlas")]
    API --> AI["🧠 AI providers"]
    API --> FC["🔍 Google Fact Check"]
    GN["📰 GNews / NewsData"] --> API
    API --> FH["🌎 Finnhub"]
    API --> PY["🐍 FastAPI sidecar"]
    PY --> NSE["🇮🇳 NSE / Yahoo Finance"]
```

**Database-first reads:** the feed is served from MongoDB. News collection and AI processing run separately in the background, so readers do not wait for them.

---

## 🤖 AI enrichment pipeline

```mermaid
flowchart TD
    A["📥 Fetch articles"] --> B{"Already stored?"}
    B -- Yes --> S["⏭️ Skip"]
    B -- No --> C["⚡ Groq"]
    C -- success --> F["🔍 Google Fact Check"]
    C -- fails --> D["✨ Gemini"]
    D -- success --> F
    D -- fails --> E["🟩 NVIDIA"]
    E -- success --> F
    E -- fails --> X["⚠️ Marked as not enriched"]
    F --> T["🛡️ Trust score"]
    T --> M[("💾 MongoDB")]
    X --> M
```

If every AI provider fails, the article is stored without a made-up summary, category or score.

### 🛡️ How the trust score works

| Situation | Score |
|---|---|
| A published fact-check matches | **60%** fact-check + **40%** AI |
| No match | **100%** AI |

| Score | Label |
|:-:|---|
| 75–100 | 🟢 Verified |
| 50–74 | 🔵 Likely Accurate |
| 30–49 | ⚪ Unverified |
| 0–29 | 🔴 Disputed |

> [!IMPORTANT]
> The score is an automated signal, not proof. A "Verified" label can come from the AI assessment alone, and fact-check matching is based on the headline. Check the original source for anything that matters.

---

## ⏱ News collection schedule

```mermaid
pie showData
    title Scheduled GNews requests per day (360 of a 500 budget)
    "India headlines" : 72
    "India nation" : 72
    "India regional" : 48
    "India institutions" : 48
    "Technology worldwide" : 48
    "AI worldwide" : 48
    "Education India" : 24
```

The remaining budget covers startup runs and manual runs. A daily guard stops requests at the limit.

---

## 🚀 Quick start

### Prerequisites

- Node.js 22 or newer
- Python 3.11 or 3.12 (for Indian market data)
- A MongoDB Atlas database and a Supabase project

### 1. Clone

```bash
git clone https://github.com/Mustafa-Jawadwala/NextTech_Daily.git
cd NextTech_Daily
```

### 2. Backend

```bash
cd server
npm install
cp .env.example .env     # then fill in your keys
npm start
```

> [!NOTE]
> Add `PORT=5000` to `server/.env` for local development. The Vite proxy expects port 5000, while the server defaults to 10000.

### 3. Indian market sidecar

```bash
cd indian-market-service
pip install -r requirements.txt
uvicorn main:app --port 8001
```

Then set `INDIAN_MARKET_SERVICE_URL=http://localhost:8001` in `server/.env`.

### 4. Frontend

From the project root:

```bash
npm install
cp .env.example .env     # add your Supabase URL and publishable key
npm run dev
```

Open **http://localhost:5173**.

### 5. Database setup

Run the files in `supabase/migrations/` in order in the Supabase SQL editor. They create the bookmarks and notification preference tables with Row Level Security.

---

## 🔐 Environment variables

<details>
<summary><b>Backend: <code>server/.env</code></b></summary>

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | Article storage and background collection |
| `NEWS_PROVIDER` | `gnews` or `newsdata` |
| `GNEWS_API_KEY` / `NEWSDATA_API_KEY` | Key for the chosen news provider |
| `GROQ_NEWS_API_KEY`, `GROQ_NEWS_MODEL` | Primary article enrichment |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Second fallback |
| `NVIDIA_API_KEY`, `NVIDIA_MODEL` | Third fallback |
| `GROQ_API_KEY`, `GROQ_MODEL` | AI assistant |
| `GOOGLE_FACTCHECK_API_KEY` | Fact-check matching (optional) |
| `FINNHUB_API_KEY_2` | US stock quotes |
| `INDIAN_MARKET_SERVICE_URL` | Address of the Python sidecar |
| `INDIAN_MARKET_SERVICE_TOKEN` | Shared secret between backend and sidecar |

See `server/.env.example` for rate limit and budget settings.

</details>

<details>
<summary><b>Frontend: <code>.env</code></b></summary>

| Variable | Purpose |
|---|---|
| `VITE_SUPABASE_URL` | Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Publishable key |
| `VITE_CONTACT_EMAIL` | Contact page address (optional) |

Anything prefixed `VITE_` is visible in the browser. Never put private keys there.

</details>

---

## 📡 API reference

| Method | Endpoint | Description |
|:-:|---|---|
| `GET` | `/api/news` | Feed, with `q`, `category`, `source`, `limit`, `cursor` |
| `GET` | `/api/news/:id` | One article |
| `POST` | `/api/news/by-ids` | Several articles, used for bookmarks |
| `GET` | `/api/categories` | Article count per category |
| `GET` | `/api/market` | Market page data |
| `POST` | `/api/assistant` | General news assistant |
| `POST` | `/api/assistant/article` | Questions about one article |

---

## 📂 Project structure

```text
NextTech_Daily/
├── src/                      # React frontend
│   ├── components/           # Reusable UI
│   ├── pages/                # Route screens
│   ├── context/              # Auth, theme, bookmarks, toasts
│   ├── hooks/                # Data fetching
│   └── styles/               # Hand-written CSS
├── server/                   # Express backend
│   ├── providers/            # News and market sources
│   ├── services/             # Ingestion, AI, trust score, assistant
│   ├── routes/               # Market route
│   ├── db/                   # MongoDB access
│   └── tests/
├── indian-market-service/    # Python FastAPI sidecar
├── supabase/migrations/      # SQL schema and access rules
└── worker.js                 # Cloudflare Worker: static site + API proxy
```

---

## ☁️ Deployment

| Part | Configuration in this repo |
|---|---|
| Frontend | Cloudflare (`wrangler.jsonc`, `worker.js`) or Netlify (`netlify.toml`) |
| Backend | Render |
| Indian market sidecar | FastAPI Cloud (`pyproject.toml`) |

---

## 🙏 Data and API credits

[GNews](https://gnews.io) • [NewsData.io](https://newsdata.io) • [Google Fact Check Tools](https://toolbox.google.com/factcheck/apis) • [Finnhub](https://finnhub.io) • NSE India • Yahoo Finance

Market information is for learning and awareness only. It is not investment advice.

---

## 👤 Author

**Mustafa Jawadwala** ([@Mustafa-Jawadwala](https://github.com/Mustafa-Jawadwala))

Built as a University of Mumbai Community Engagement Project (B.Sc. IT, 2026–2027).

<div align="center">

⭐ **If you find this project useful, give it a star.**

</div>
