
const BACKEND_URL = "https://nexttech-daily-backend.onrender.com";

export default {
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
  }
};
