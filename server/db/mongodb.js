const dns = require("dns");

/**
 * Local DNS resolvers can fail/time out on the underscore-prefixed SRV
 * query Atlas requires (_mongodb._tcp.<host>) even when the record
 * itself is healthy and resolves fine via a public resolver. The
 * MongoDB Node driver resolves `mongodb+srv://` hosts using Node's
 * dns.resolveSrv/dns.resolveTxt (the c-ares-based resolver, which
 * honors dns.setServers()) — a *different* code path from dns.lookup()
 * (the OS resolver) that plain HTTP clients like axios use for the
 * NewsData/Gemini/Google Fact Check calls elsewhere in this app. So
 * this only redirects SRV/TXT lookups for the mongodb+srv:// URI below;
 * it does not change DNS resolution for anything else in the process,
 * and does not touch the OS/Windows resolver.
 *
 * Must run before the first SRV lookup, i.e. before MongoClient.connect()
 * — placed here, at module load time, guarantees that.
 */
dns.setServers(["1.1.1.1", "1.0.0.1"]);

const { MongoClient } = require("mongodb");

const DB_NAME = "nexttechdaily";

let client = null;
let clientPromise = null;
let indexesEnsured = false;

/**
 * Strips anything that looks like a MongoDB connection string (which
 * embeds the username/password) out of a string before it's ever
 * logged. Defense in depth on top of never logging `MONGODB_URI`
 * directly — some driver error messages can echo back the URI they
 * tried to connect with.
 */
function sanitize(message) {
  if (!message) return message;
  return String(message).replace(/mongodb(\+srv)?:\/\/\S+/gi, "mongodb://[redacted]");
}

async function ensureIndexes(db) {
  if (indexesEnsured) return;
  try {
    // Unique on the normalized article id — this is what makes upserts
    // duplicate-safe. Descending on publishedAt for getRecentArticles().
    await db.collection("articles").createIndex({ id: 1 }, { unique: true });
    await db.collection("articles").createIndex({ publishedAt: -1 });
    // Sparse (skips docs with no url), NOT unique — this backs the
    // ingestion dedup check (articleExists) so a URL lookup doesn't
    // scan the collection. Not unique because dedup here is a basic
    // "have we seen this id or url" check, not a hard constraint —
    // articleExists() is what actually prevents duplicate processing.
    await db.collection("articles").createIndex({ url: 1 }, { sparse: true });
    indexesEnsured = true;
    console.log("[NextTech Daily] MongoDB indexes ensured");
  } catch (err) {
    // Index creation failing (e.g. a permissions issue) shouldn't block
    // normal reads/writes — log it and let getDb() still return the
    // handle. We'll just retry ensuring indexes on the next call.
    console.warn("[NextTech Daily] MongoDB index creation failed:", sanitize(err.message));
  }
}

/**
 * Lazily creates and connects a single shared MongoClient, reused
 * across every call rather than reconnecting per request. Resolves to
 * the connected `Db` handle (database: "nexttechdaily").
 *
 * Never logs MONGODB_URI, username, or password — only whether the
 * connection succeeded or failed (see `sanitize` above).
 *
 * Rejects — does not crash the process — if MONGODB_URI is missing or
 * MongoDB is unreachable. Callers (server.js, articleRepository.js)
 * are expected to catch this so a temporary MongoDB outage degrades
 * persistence rather than taking down the API.
 */
async function getDb() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI not configured");
  }

  if (!clientPromise) {
    client = new MongoClient(uri, {
      serverSelectionTimeoutMS: 8000,
    });
    clientPromise = client
      .connect()
      .then((connected) => {
        console.log("[NextTech Daily] MongoDB connected");
        return connected;
      })
      .catch((err) => {
        // Reset so the next call retries instead of being permanently
        // stuck on a rejected promise from one transient failure.
        clientPromise = null;
        console.error("[NextTech Daily] MongoDB connection failed:", sanitize(err.message));
        throw err;
      });
  }

  const connectedClient = await clientPromise;
  const db = connectedClient.db(DB_NAME);
  await ensureIndexes(db);
  return db;
}

module.exports = { getDb, DB_NAME };
