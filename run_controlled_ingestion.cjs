const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "server/.env") });
const { runIngestion } = require("./server/services/ingestion");

async function main() {
  console.log("--- CONTROLLED INGESTION START ---");
  try {
    // Using a simplified call to verify
    const stats = await runIngestion("general-india");
    console.log("Ingestion Stats:", stats);
  } catch (err) {
    console.error("Ingestion Failed:", err.message);
    process.exit(1);
  }
  console.log("--- CONTROLLED INGESTION END ---");
}
main();
