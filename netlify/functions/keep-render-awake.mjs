const RENDER_BACKEND_URL = process.env.RENDER_BACKEND_URL;

export default async () => {
  if (!RENDER_BACKEND_URL) {
    console.error("[Render Keep-Alive] RENDER_BACKEND_URL is not configured.");
    return;
  }

  try {
    const response = await fetch(RENDER_BACKEND_URL, {
      method: "GET",
    });

    const body = await response.text();

    console.log(
      `[Render Keep-Alive] ${response.status} ${response.statusText} — ${body}`
    );
  } catch (error) {
    console.error("[Render Keep-Alive] Request failed:", error);
  }
};

export const config = {
  schedule: "*/10 * * * *",
};