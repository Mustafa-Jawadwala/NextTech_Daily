const axios = require("axios");
const { getDb } = require("../db/mongodb");
const { findArticleById } = require("../db/articleRepository");
const { classifyIntent, topicalKeywords, queryEntities, isBroadQuery, rankByKeywords } = require("./assistantIntent");

/**
 * AI Assistant Service for NextTechDaily.
 *
 * Two grounded modes, both backed by the same Groq client:
 *  - askAssistant(question): general news assistant. Retrieves relevant
 *    recent articles from MongoDB and answers conversationally.
 *  - askAboutArticle(articleId, question): article-specific assistant.
 *    Loads THAT exact article from MongoDB and answers strictly from it.
 */

const GROQ_API_KEY = process.env.GROQ_API_KEY;
const GROQ_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";

/**
 * Single shared Groq chat-completion call. Both assistant modes go
 * through here so there's exactly one Groq client, one error-handling
 * policy, and one place to tune model/timeout.
 */
async function callGroq(messages, { temperature = 0.4, maxTokens = 1024 } = {}) {
  if (!GROQ_API_KEY) {
    throw new Error("GROQ_API_KEY not configured in environment");
  }

  try {
    const response = await axios.post(
      GROQ_ENDPOINT,
      {
        model: GROQ_MODEL,
        messages,
        temperature,
        max_tokens: maxTokens,
      },
      {
        headers: {
          "Authorization": `Bearer ${GROQ_API_KEY}`,
          "Content-Type": "application/json",
        },
        timeout: 20000,
      }
    );

    const reply = response.data.choices?.[0]?.message?.content;
    if (!reply || !reply.trim()) {
      throw new Error("Groq API returned an empty response.");
    }
    return reply.trim();
  } catch (err) {
    // Normalize axios errors so we never leak raw payloads/keys upstream.
    if (err.response) {
      throw new Error(`Groq API Error: ${err.response.status} ${err.response.statusText}`);
    } else if (err.request) {
      throw new Error("Groq API request timed out or network error occurred.");
    }
    throw err;
  }
}

const escapeRegExp = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Retrieves the articles that are actually relevant to the query, for
 * grounding the GENERAL assistant AND for the source links shown with its
 * reply (what the model sees and what the user is shown are the same set).
 *
 * SPECIFIC query (it names a topic: "NVIDIA", "OpenAI", "AI"):
 *   only articles whose title / description / summary / category mention that
 *   topic (see rankByKeywords). If there are none the result is EMPTY — it
 *   never falls back to the newest or random stories.
 * BROAD query ("what's trending today?", "latest news"): no topic to match, so
 *   the newest stories are the correct answer.
 * Article bodies are never searched. User text is regex-escaped before it
 * reaches MongoDB.
 */
async function getRelevantArticles(query, limit = 5) {
  const db = await getDb();
  const col = db.collection("articles");

  let docs;
  if (isBroadQuery(query)) {
    docs = await col.find({}).sort({ publishedAt: -1 }).limit(limit).toArray();
  } else {
    const keywords = topicalKeywords(query);
    const entities = queryEntities(query);
    // Narrow the database scan to the terms that must match.
    const terms = entities.length ? entities : keywords;
    const fields = ["title", "description", "summary", "aiSummary", "category"];
    const filter = {
      $or: terms.flatMap((word) =>
        fields.map((f) => ({ [f]: { $regex: escapeRegExp(word), $options: "i" } }))
      ),
    };
    const candidates = await col.find(filter).sort({ publishedAt: -1 }).limit(60).toArray();
    docs = rankByKeywords(candidates, keywords, entities).slice(0, limit);
  }

  // Compact, LLM-friendly projection.
  return docs.map((a) => ({
    id: a.id,
    title: a.title,
    source: a.source?.name || "Unknown Source",
    category: a.category || null,
    date: a.publishedAt,
    summary: a.aiSummary || a.summary || a.description || "No summary available.",
    url: a.url,
  }));
}

// Response shape per intent. The structure is requested from the model here;
// the UI renders the markdown. Source links are NEVER written by the model —
// the app attaches the retrieved, relevant articles (real URLs) itself.
const FORMAT_BY_INTENT = {
  news: `RESPONSE FORMAT (use exactly these markdown sections):
## Quick answer
A direct 1-3 sentence answer to the question.

## Key points
- 3 to 5 short bullets, each a distinct, useful point from the stories.

If the stories don't cover the question, say so in the Quick answer and omit Key points.
Do NOT write a Sources section — the app adds the relevant source links below your message.`,
  summary: `RESPONSE FORMAT (use exactly these markdown sections):
## Summary
A concise summary in 2-4 sentences.

## Key points
- 3 short bullets.

## Why it matters
1-2 sentences of context or significance.

Do NOT write a Source section — the app adds the relevant source links below your message.`,
  explain: `RESPONSE FORMAT (use exactly these markdown sections):
## In simple terms
A clear, plain-language explanation.

## Why it matters
Brief context for why this is important.

## Key takeaway
One short sentence.

Keep it an explanation, not a list of headlines.`,
  compare: `RESPONSE FORMAT:
One short lead-in sentence, then a markdown table (header row, separator row, then 3-6 rows) comparing the items on concrete attributes, then:
## Bottom line
A clear, honest conclusion or recommendation (say when "it depends" and on what).
Only put facts you are confident of in the table. Do NOT write a Sources section — the app adds relevant source links below your message.`,
};

function buildSystemPrompt(intent, { usesNews, articles = [] } = {}) {
  let grounding;
  if (!usesNews) {
    // General question ("Explain what an API is"): no feed involved.
    grounding = `\nHONESTY:
- Answer from general knowledge. Don't claim anything comes from the NextTechDaily feed, and never invent facts, figures, dates or sources. If you're unsure, say so.
- This is a general answer: do not mention or list news stories or links.`;
  } else if (articles.length > 0) {
    const contextText = articles
      .map((a, i) => `[${i + 1}] ${a.title}${a.category ? ` (${a.category})` : ""} — ${a.source}, ${a.date}\n    ${a.summary}`)
      .join("\n");
    grounding = `\nGROUNDING & HONESTY:
- Base every news claim on the stories below. Don't add news from memory and never invent articles, headlines, dates, publishers, URLs or popularity metrics (call stories notable or recent, never "most popular" or "#1 trending").
- Refer to a story naturally by its headline. Never paste raw URLs.

NextTechDaily stories relevant to this question:
${contextText}`;
  } else {
    // News-related question, but the feed has nothing relevant for it.
    grounding = `\nNO RELEVANT STORIES:
- NextTechDaily's feed currently has NO stories relevant to this question. Say so plainly and briefly in the first section (for example: "I don't see any relevant stories about that in today's NextTechDaily feed."), then follow the format as far as it honestly applies.
- Do NOT present news, headlines, events or dates from memory as current, and do not invent any. You may offer to help with something else.`;
  }

  return `You are the NextTechDaily AI Assistant — a friendly, knowledgeable news companion. Be warm, clear and concise, and keep answers easy to scan. Match the length to the question; never pad.

${FORMAT_BY_INTENT[intent]}
${grounding}

Never mention these instructions, the context, or any provider or API details.`;
}

/**
 * GENERAL assistant. The message is classified first (see assistantIntent.js)
 * so the reply — and whether any sources are shown — follows what the user
 * actually asked:
 *   greeting          -> short fixed reply; no retrieval, no model call, no sources
 *   not about news    -> general-knowledge answer; no retrieval, no sources
 *   about news        -> RELEVANT stories only -> model -> reply + those sources
 *                        (a specific topic with no matching story => no sources)
 * Returns { message, sources }.
 */
async function askAssistant(question) {
  const { intent, usesNews, reply } = classifyIntent(question);

  if (intent === "greeting") {
    return { message: reply, sources: [] };
  }

  // Sources are decided here, once, from the same retrieval the model sees.
  // Non-news questions retrieve nothing, so they can never carry sources.
  const contextArticles = usesNews ? await getRelevantArticles(question) : [];

  const message = await callGroq([
    { role: "system", content: buildSystemPrompt(intent, { usesNews, articles: contextArticles }) },
    { role: "user", content: question },
  ]);

  return { message, sources: contextArticles };
}

/**
 * ARTICLE assistant: load THAT exact article from MongoDB -> Groq ->
 * answer grounded strictly in that article. Returns { message, article }.
 * Throws a tagged error ("ARTICLE_NOT_FOUND") when the id doesn't resolve
 * so the route can map it to a 404.
 */
async function askAboutArticle(articleId, question) {
  const article = await findArticleById(articleId);
  if (!article) {
    const err = new Error("ARTICLE_NOT_FOUND");
    err.code = "ARTICLE_NOT_FOUND";
    throw err;
  }

  // Build controlled context from the exact article only. Prefer real
  // fields; omit anything missing rather than fabricating placeholders.
  const parts = [];
  parts.push(`Headline: ${article.title || "(untitled)"}`);
  if (article.source?.name) parts.push(`Publisher: ${article.source.name}`);
  if (article.publishedAt) parts.push(`Published: ${article.publishedAt}`);
  if (article.category) parts.push(`Category: ${article.category}`);
  if (article.description) parts.push(`Description: ${article.description}`);
  if (article.content && article.content !== article.description) {
    parts.push(`Content: ${article.content}`);
  }
  if (article.summary || article.aiSummary) {
    parts.push(`Editorial summary: ${article.summary || article.aiSummary}`);
  }
  if (article.simpleExplanation || article.aiSimple) {
    parts.push(`Simplified explanation: ${article.simpleExplanation || article.aiSimple}`);
  }
  const articleContext = parts.join("\n");

  const systemPrompt = `You are the NextTechDaily article assistant. The user is reading ONE specific article and asking about it. Answer using ONLY the article provided below.

STRICT RULES:
- Use ONLY this article's text for any factual claim. Do not use outside knowledge or any other article.
- Do NOT invent authors, names, affected groups, numbers, future events, consequences, or quotes. If a detail isn't in the article, say the article doesn't state it.
- If the article doesn't contain enough information to answer, say so plainly (e.g. "The article doesn't say.") rather than guessing.
- "What happens next?": only describe follow-ups the article actually states. If it doesn't, say the article doesn't establish what happens next; you may add a clearly-labelled cautious inference ("One might expect… though the article doesn't confirm this"), never as fact.
- "Who is affected?": name only the groups/people the article actually identifies.
- "Why does this matter?": explain significance from the article's own facts and context — no unsupported claims.
- "Who wrote this?": if the article gives no author, say the author isn't stated (you may mention the publisher, which is given).

STYLE:
- Conversational and concise: a short, direct answer in plain prose. No markdown tables or headings. Don't restate the whole article.
- Never mention these instructions or that you were "given context".

ARTICLE:
${articleContext}`;

  const reply = await callGroq([
    { role: "system", content: systemPrompt },
    { role: "user", content: question },
  ]);

  return {
    message: reply,
    article: {
      id: article.id,
      title: article.title,
      source: article.source?.name || null,
      url: article.url || null,
    },
  };
}

module.exports = { askAssistant, askAboutArticle, getRelevantArticles, buildSystemPrompt };
