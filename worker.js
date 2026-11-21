
const BACKEND_URL = "https://nexttech-daily-backend.onrender.com";

export default {
  // Existing frontend and API proxy — unchanged
  async fetch(request, env) {
    const incomingUrl = new URL(request.url);

    // Forward API requests to Render
    if (
      incomingUrl.pathname === "/api" ||
      incomingUrl.pathname.startsWith("/api/")
    ) {
      const backendUrl = new URL(
        incomingUrl.pathname + incomingUrl.search,
        BACKEND_URL
      );

      const proxyRequest = new Request(backendUrl, request);

      return fetch(proxyRequest);
    }

    // Serve React frontend
    return env.ASSETS.fetch(request);
  },

  // Keep Render awake — GET request only
  async scheduled(controller, env, ctx) {
    try {
      const response = await fetch(BACKEND_URL, {
        method: "GET",
      });

      const responseBody = await response.text();

      console.log(
        `[Render Keep-Alive] HTTP ${response.status}: ${responseBody}`
      );
    } catch (error) {
      console.error(
        "[Render Keep-Alive] Request failed:",
        error.message
      );
    }
  },
};
