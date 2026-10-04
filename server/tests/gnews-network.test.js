/**
 * Tests for the GNews provider (server/providers/gnews.js) network resilience.
 *
 * Verifies:
 *   - IPv4 preference is configured (custom DNS lookup + httpsAgent)
 *   - Transient network errors (ETIMEDOUT, ECONNRESET) are retried
 *   - Permanent HTTP 4xx errors are NOT retried
 *   - Retry count is bounded (no infinite loop)
 *   - One failed feed does not crash/terminate others
 *   - GNews API key and query semantics are preserved
 *
 * No live API calls — axios is mocked.
 * Run with: node server/tests/gnews-network.test.js
 */

const path = require("path");
const fs = require("fs");

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log(`  PASS: ${msg}`); }
  else { failed++; console.error(`  FAIL: ${msg}`); }
}

/** Load a FRESH copy of gnews.js with axios replaced by `mockAxios`. */
function loadWithMockAxios(mockAxios) {
  const axiosResolved = require.resolve("axios");
  const modPath = path.resolve(__dirname, "..", "providers", "gnews.js");

  // Also need to mock the url normalizer
  const normalizerPath = path.resolve(__dirname, "..", "db", "urlNormalizer.js");
  const savedNormalizer = require.cache[normalizerPath];
  const savedAxios = require.cache[axiosResolved];

  require.cache[axiosResolved] = { id: axiosResolved, filename: axiosResolved, loaded: true, exports: mockAxios };
  // Provide a minimal normalizer mock if the real one isn't available
  if (!savedNormalizer) {
    require.cache[normalizerPath] = {
      id: normalizerPath, filename: normalizerPath, loaded: true,
      exports: { normalizeUrl: (url) => url }
    };
  }
  delete require.cache[modPath];

  let mod;
  try {
    mod = require("../providers/gnews");
  } finally {
    if (savedAxios) require.cache[axiosResolved] = savedAxios;
    else delete require.cache[axiosResolved];
    if (!savedNormalizer) delete require.cache[normalizerPath];
    delete require.cache[modPath];
  }
  return mod;
}

function gnewsResponse(articles = []) {
  return { data: { totalArticles: articles.length, articles } };
}

const SAMPLE_ARTICLE = {
  title: "Test Article",
  description: "Description",
  content: "Full content",
  url: "https://example.com/article",
  image: "https://example.com/image.jpg",
  publishedAt: "2024-01-01T00:00:00Z",
  source: { name: "Test Source", url: "https://example.com", country: "US" },
};

async function run() {
  console.log("Running NextTechDaily GNews Network Resilience Tests...\n");

  const prevKey = process.env.GNEWS_API_KEY;
  process.env.GNEWS_API_KEY = "fake-gnews-key-for-testing";

  // === 1. IPv4 preference is configured ===
  console.log("=== 1. IPv4 / network configuration ===");
  {
    const gnewsCode = fs.readFileSync(
      path.resolve(__dirname, "..", "providers", "gnews.js"),
      "utf8"
    );
    assert(gnewsCode.includes("family: 4"), "gnews.js configures DNS lookup with family: 4 (IPv4 preference)");
    assert(gnewsCode.includes("dns.lookup"), "gnews.js uses custom dns.lookup for IPv4");
    assert(gnewsCode.includes("https.Agent"), "gnews.js creates a custom HTTPS agent");
    assert(gnewsCode.includes("httpsAgent"), "gnews.js passes httpsAgent to axios");
    // The IPv6 address 2604:a880:400:d0::1a90:a001 is documented in a comment as the
    // problematic address that causes ETIMEDOUT. It must NOT appear as a hardcoded
    // connection target (string literal, variable assignment, etc.) — only in comments.
    const executableCode = gnewsCode
      .split("\n")
      .map((line) => line.split("//")[0]) // strip single-line comments
      .join("\n");
    assert(
      !executableCode.includes("2604:a880"),
      "gnews.js does NOT hardcode the IPv6 address as an executable connection target"
    );
    assert(!gnewsCode.includes("rejectUnauthorized"), "gnews.js does NOT disable TLS verification");
  }

  // === 2. Successful fetch works normally ===
  console.log("\n=== 2. Successful fetch ===");
  {
    let getCalls = 0;
    const mockAxios = {
      get: async () => { getCalls++; return gnewsResponse([SAMPLE_ARTICLE]); },
    };
    const gnews = loadWithMockAxios(mockAxios);
    const articles = await gnews.fetchArticles({ country: "us" });

    assert(getCalls === 1, "makes exactly one request on success");
    assert(articles.length === 1 && articles[0].title === "Test Article", "returns normalized articles");
  }

  // === 3. Transient ETIMEDOUT is retried ===
  console.log("\n=== 3. Transient ETIMEDOUT retry ===");
  {
    let calls = 0;
    const mockAxios = {
      get: async () => {
        calls++;
        if (calls <= 2) {
          const err = new Error("connect ETIMEDOUT");
          err.code = "ETIMEDOUT";
          throw err;
        }
        return gnewsResponse([SAMPLE_ARTICLE]);
      },
    };
    const gnews = loadWithMockAxios(mockAxios);
    const articles = await gnews.fetchArticles({ country: "us" });

    assert(calls === 3, `retried twice then succeeded (${calls} total calls)`);
    assert(articles.length === 1, "returns articles after retry");
  }

  // === 4. Transient ECONNRESET is retried ===
  console.log("\n=== 4. Transient ECONNRESET retry ===");
  {
    let calls = 0;
    const mockAxios = {
      get: async () => {
        calls++;
        if (calls === 1) {
          const err = new Error("read ECONNRESET");
          err.code = "ECONNRESET";
          throw err;
        }
        return gnewsResponse([SAMPLE_ARTICLE]);
      },
    };
    const gnews = loadWithMockAxios(mockAxios);
    const articles = await gnews.fetchArticles({ country: "us" });

    assert(calls === 2, "retried once after ECONNRESET then succeeded");
    assert(articles.length === 1, "returns articles after ECONNRESET retry");
  }

  // === 5. Transient ENETUNREACH is retried ===
  console.log("\n=== 5. Transient ENETUNREACH retry ===");
  {
    let calls = 0;
    const mockAxios = {
      get: async () => {
        calls++;
        if (calls === 1) {
          const err = new Error("connect ENETUNREACH");
          err.code = "ENETUNREACH";
          throw err;
        }
        return gnewsResponse([SAMPLE_ARTICLE]);
      },
    };
    const gnews = loadWithMockAxios(mockAxios);
    const articles = await gnews.fetchArticles({ country: "us" });

    assert(calls === 2, "retried once after ENETUNREACH then succeeded");
  }

  // === 6. Permanent HTTP 4xx is NOT retried ===
  console.log("\n=== 6. Permanent 4xx — no retry ===");
  {
    let calls = 0;
    const mockAxios = {
      get: async () => {
        calls++;
        const err = new Error("Request failed with status code 403");
        err.response = { status: 403, data: { errors: ["Forbidden"] } };
        throw err;
      },
    };
    const gnews = loadWithMockAxios(mockAxios);
    let thrown = null;
    try {
      await gnews.fetchArticles({ country: "us" });
    } catch (e) { thrown = e; }

    assert(thrown !== null, "403 error is thrown");
    assert(calls === 1, `permanent 4xx is NOT retried (${calls} call)`);
  }

  // === 7. HTTP 401 (invalid API key) is NOT retried ===
  console.log("\n=== 7. 401 invalid API key — no retry ===");
  {
    let calls = 0;
    const mockAxios = {
      get: async () => {
        calls++;
        const err = new Error("Request failed with status code 401");
        err.response = { status: 401, data: { errors: ["Unauthorized"] } };
        throw err;
      },
    };
    const gnews = loadWithMockAxios(mockAxios);
    let thrown = null;
    try {
      await gnews.fetchArticles({ country: "us" });
    } catch (e) { thrown = e; }

    assert(thrown !== null, "401 error is thrown");
    assert(calls === 1, `401 is NOT retried (${calls} call)`);
  }

  // === 8. Retry count is bounded (persistent failure) ===
  console.log("\n=== 8. Bounded retries ===");
  {
    let calls = 0;
    const mockAxios = {
      get: async () => {
        calls++;
        const err = new Error("connect ETIMEDOUT");
        err.code = "ETIMEDOUT";
        throw err;
      },
    };
    const gnews = loadWithMockAxios(mockAxios);
    let thrown = null;
    try {
      await gnews.fetchArticles({ country: "us" });
    } catch (e) { thrown = e; }

    assert(thrown !== null, "throws after exhausting retries");
    assert(calls === 3, `stops after 3 attempts (1 + 2 retries), not infinite (was ${calls})`);
  }

  // === 9. HTTP 5xx from GNews is retried ===
  console.log("\n=== 9. HTTP 5xx retry ===");
  {
    let calls = 0;
    const mockAxios = {
      get: async () => {
        calls++;
        if (calls === 1) {
          const err = new Error("Request failed with status code 502");
          err.response = { status: 502, data: {} };
          throw err;
        }
        return gnewsResponse([SAMPLE_ARTICLE]);
      },
    };
    const gnews = loadWithMockAxios(mockAxios);
    const articles = await gnews.fetchArticles({ country: "us" });

    assert(calls === 2, "retried once after 502 then succeeded");
    assert(articles.length === 1, "returns articles after 5xx retry");
  }

  // === 10. One feed failure does not terminate others ===
  console.log("\n=== 10. Feed failure isolation ===");
  {
    // Verify ingestion.js catches provider fetch failures per-feed
    const ingestionCode = fs.readFileSync(
      path.resolve(__dirname, "..", "services", "ingestion.js"),
      "utf8"
    );
    assert(
      ingestionCode.includes("provider fetch failed") && ingestionCode.includes("catch (err)"),
      "ingestion.js catches provider fetch failures per-feed"
    );

    // The scheduler catches per-feed errors
    assert(
      ingestionCode.includes(".catch((err)") && ingestionCode.includes("Scheduled ingestion run failed"),
      "scheduler catches per-feed run failures (one feed crash doesn't stop others)"
    );

    // Per-feed overlap protection — each feed has its own running flag
    assert(
      ingestionCode.includes("running.get(feed.name)") && ingestionCode.includes("running.set(feed.name"),
      "per-feed overlap protection is independent"
    );
  }

  // === 11. Query semantics preserved ===
  console.log("\n=== 11. Query semantics preserved ===");
  {
    let capturedConfig = null;
    const mockAxios = {
      get: async (url, config) => { capturedConfig = { url, ...config }; return gnewsResponse([]); },
    };
    const gnews = loadWithMockAxios(mockAxios);
    await gnews.fetchArticles({ country: "in", category: "technology", keyword: "AI", language: "en" });

    assert(capturedConfig.url === "https://gnews.io/api/v4/top-headlines", "default endpoint is top-headlines");
    assert(capturedConfig.params.apikey === "fake-gnews-key-for-testing", "API key is passed");
    assert(capturedConfig.params.country === "in", "country param preserved");
    assert(capturedConfig.params.category === "technology", "category param preserved");
    assert(capturedConfig.params.q === "AI", "keyword → q mapping preserved");
    assert(capturedConfig.params.lang === "en", "language param preserved");
  }

  // Restore env
  if (prevKey === undefined) delete process.env.GNEWS_API_KEY; else process.env.GNEWS_API_KEY = prevKey;

  console.log("\n" + "=".repeat(60));
  console.log(`RESULTS: ${passed}/${passed + failed} passed, ${failed} failed`);
  if (failed > 0) { console.error("❌ SOME TESTS FAILED"); process.exit(1); }
  console.log("✅ ALL GNEWS NETWORK RESILIENCE TESTS PASSED");
}

run().catch((err) => { console.error("Test runner error:", err); process.exit(1); });
