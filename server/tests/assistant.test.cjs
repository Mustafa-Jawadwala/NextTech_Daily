const assert = require("assert");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });
const { askAssistant, getRelevantArticles } = require("../services/assistant");
const { getDb } = require("../db/mongodb");
const axios = require("axios");
const sinon = require("sinon");

async function runTests() {
  console.log("--- Assistant Backend Tests ---");
  
  const db = await getDb();
  const testArticle = {
    id: "test-ai-1",
    title: "The Future of AI in 2026",
    description: "AI is evolving rapidly with new models.",
    content: "Detailed content about AI evolution...",
    category: "technology",
    publishedAt: new Date().toISOString(),
    source: { name: "AI News" },
    url: "https://example.com/ai"
  };
  await db.collection("articles").updateOne({ id: testArticle.id }, { $set: testArticle }, { upsert: true });

  try {
    // Test 1: getRelevantArticles retrieval
    const relevant = await getRelevantArticles("AI developments");
    const found = relevant.some(a => a.id === "test-ai-1");
    console.log(`Test 1 (Retrieval): ${found ? "PASS" : "FAIL"}`);

    // Test 2: askAssistant with mocked Groq success
    const stub = sinon.stub(axios, "post").resolves({
      data: { choices: [{ message: { content: "AI is evolving!" } }] }
    });
    const res = await askAssistant("What is AI?");
    console.log(`Test 2 (Groq Success): ${res.message === "AI is evolving!" ? "PASS" : "FAIL"}`);
    stub.restore();

    // Test 3: Groq failure
    const stubFail = sinon.stub(axios, "post").rejects(new Error("Groq API Error"));
    try {
      await askAssistant("What is AI?");
      console.log(`Test 3 (Groq Failure): FAIL (did not throw)`);
    } catch (e) {
      console.log(`Test 3 (Groq Failure): PASS (${e.message})`);
    }
    stubFail.restore();

    // Test 4: Missing API Key
    const originalKey = process.env.GROQ_API_KEY;
    delete process.env.GROQ_API_KEY;
    try {
      await askAssistant("What is AI?");
      console.log(`Test 4 (Missing Key): FAIL (did not throw)`);
    } catch (e) {
      console.log(`Test 4 (Missing Key): PASS (${e.message})`);
    }
    process.env.GROQ_API_KEY = originalKey;

  } catch (err) {
    console.error("Unexpected Test Error:", err);
  }
}

runTests();
