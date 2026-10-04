// Deterministic "related stories" selection (no AI, no network). Pure so it
// can be unit-tested. Works on already-mapped articles from the live feed.
//
// Score = 3 * shared named entities (capitalised words / tickers in the title)
//       + 1 * shared significant words (title + description)
//       + 1 if same category.
// An article is "related" only at score >= MIN_RELATED_SCORE (2): that is
// same category + at least one shared meaningful keyword, OR two shared
// keywords, OR any shared named entity. A same-category match alone (score 1)
// is NOT enough, so unrelated "latest in category" stories never fill slots. Ties break by recency. Never includes the current story
// (by id, by URL, or by an identical title).

export const MIN_RELATED_SCORE = 2;
export const RELATED_LIMIT = 3;

const STOPWORDS = new Set((
  "about above after again against also amid among around because before being between both could " +
  "does doing during each from further have having here into just more most much only other over said says " +
  "same should since some such than that their them then there these they this those through under until " +
  "very were what when where which while will with would your new news report reports update latest " +
  "first last year years week time today says say " +
  "world global country countries government company companies market markets people million billion " +
  "percent state states group mark major make makes made back take takes could may might many"
).split(" "));

const words = (text) =>
  String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));

// Named entities: capitalised / ALL-CAPS tokens that are NOT the first word of
// the headline (sentence-initial capitals carry no signal).
function entities(title) {
  const tokens = String(title || "").replace(/[^A-Za-z0-9'\s-]/g, " ").split(/\s+/).filter(Boolean);
  const out = new Set();
  tokens.forEach((t, i) => {
    if (i === 0) return;
    if (/^[A-Z][A-Za-z0-9]{2,}/.test(t) && !STOPWORDS.has(t.toLowerCase())) out.add(t.toLowerCase().replace(/'s$/, ""));
  });
  return out;
}

const normTitle = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const intersect = (a, b) => [...a].filter((x) => b.has(x)).length;

export function relatedScore(current, candidate) {
  const curEnt = entities(current.title);
  const candEnt = entities(candidate.title);
  const curWords = new Set(words(`${current.title} ${current.description || ""}`));
  const candWords = new Set(words(`${candidate.title} ${candidate.description || ""}`));
  return (
    3 * intersect(curEnt, candEnt) +
    intersect(curWords, candWords) +
    (current.category && current.category === candidate.category ? 1 : 0)
  );
}

/** Merge candidate lists, de-duplicated by id (first occurrence wins). */
export function mergeById(...lists) {
  const seen = new Set();
  const out = [];
  for (const list of lists) {
    for (const a of list || []) {
      if (!a || seen.has(a.id)) continue;
      seen.add(a.id);
      out.push(a);
    }
  }
  return out;
}

export function selectRelatedStories(current, pool, limit = RELATED_LIMIT) {
  if (!current || !Array.isArray(pool)) return [];
  const curTitle = normTitle(current.title);
  const seenTitles = new Set([curTitle]);

  return pool
    .filter((a) => a && a.id !== current.id)
    .filter((a) => !(current.url && a.url && a.url === current.url))
    .filter((a) => normTitle(a.title) !== curTitle)
    .map((a) => ({ a, score: relatedScore(current, a), t: new Date(a.publishedAt).getTime() || 0 }))
    .filter((x) => x.score >= MIN_RELATED_SCORE)
    .sort((x, y) => y.score - x.score || y.t - x.t)
    .filter(({ a }) => { // no two cards with the same headline
      const k = normTitle(a.title);
      if (seenTitles.has(k)) return false;
      seenTitles.add(k);
      return true;
    })
    .slice(0, limit)
    .map((x) => x.a);
}