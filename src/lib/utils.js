/**
 * NextTechDaily — Shared utilities
 */

/** Format a Date (or ISO string) as a relative "time ago" string. */
export function timeAgo(input) {
  const date = input instanceof Date ? input : new Date(input);
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);

  const ranges = [
    ["y", 31536000],
    ["mo", 2592000],
    ["d", 86400],
    ["h", 3600],
    ["m", 60],
  ];

  for (const [label, secondsInUnit] of ranges) {
    const value = Math.floor(seconds / secondsInUnit);
    if (value >= 1) return `${value}${label} ago`;
  }
  return "just now";
}

/** Clamp a number between min/max. */
export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

/** Debounce a function call. */
export function debounce(fn, delay = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

/** Converts a 2-letter ISO country code (e.g. "US") into its flag emoji. */
export function countryFlag(code) {
  if (!code || code.length !== 2) return "🏳️";
  return code
    .toUpperCase()
    .replace(/./g, (char) => String.fromCodePoint(127397 + char.charCodeAt(0)));
}

/** The top N trending articles from a live feed — shared by Dashboard's
 * rail and the Sidebar's mobile/tablet "Trending Topics" section, so
 * both read the same definition of "trending" instead of two copies. */
export function getTrendingArticles(articles, limit = 5) {
  return articles.filter((a) => a.trending).slice(0, limit);
}
