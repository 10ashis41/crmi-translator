// POST /api/deepgram-grant  — returns a short-lived Deepgram JWT (access_token).
// Added 2026-12-04 as a workaround for a Deepgram incident in which newly created
// API keys (including temp keys from /api/deepgram-token) were rejected with 401,
// while JWTs kept working. Additive: nothing else uses this unless a page asks.
export default async (req) => {
  const apiKey = (process.env.DEEPGRAM_API_KEY || "").trim();
  const r = await fetch("https://api.deepgram.com/v1/auth/grant", {
    method: "POST",
    headers: { Authorization: `Token ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ ttl_seconds: 60 }),
  });
  const raw = await r.text();
  return new Response(raw, { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
};
