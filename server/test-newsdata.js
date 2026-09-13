require("dotenv").config({ path: "./.env" });
const axios = require("axios");

const ENDPOINT = "https://newsdata.io/api/1/latest";

async function test() {
  const apiKey = process.env.NEWSDATA_API_KEY;

  if (!apiKey) {
    console.error("❌ NEWSDATA_API_KEY is not set");
    process.exit(1);
  }

  console.log("Testing NewsData API...");
  const start = Date.now();

  try {
    const response = await axios.get(ENDPOINT, {
      params: {
        apikey: apiKey,
        language: "en",
      },
      timeout: 30000,
    });

    const elapsed = Date.now() - start;

    console.log("✅ NewsData API responded");
    console.log("Status:", response.status);
    console.log("Time:", elapsed, "ms");
    console.log("Articles:", response.data?.results?.length || 0);
    console.log("First article:", response.data?.results?.[0]?.title);

  } catch (error) {
    const elapsed = Date.now() - start;

    console.error("❌ NewsData request failed");
    console.error("Time:", elapsed, "ms");
    console.error("Error:", error.code || error.message);
    console.error("Message:", error.message);
  }
}

test();