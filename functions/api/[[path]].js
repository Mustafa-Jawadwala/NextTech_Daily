
export async function onRequest({ request }) {
  const upstreamUrl = new URL(request.url);

  // Forward the request to the existing Render backend.
  upstreamUrl.protocol = "https:";
  upstreamUrl.hostname =
    "nexttech-daily-backend.onrender.com";
  upstreamUrl.port = "";

  // Preserve method, headers, query parameters and body.
  const proxyRequest = new Request(
    upstreamUrl.toString(),
    request
  );

  return fetch(proxyRequest);
}
