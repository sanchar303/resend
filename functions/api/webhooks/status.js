function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, max-age=0",
      "x-content-type-options": "nosniff"
    }
  });
}

export async function onRequestGet({ request, env }) {
  const origin = new URL(request.url).origin;
  return json({
    configured: typeof env.RESEND_WEBHOOK_SECRET === "string" && env.RESEND_WEBHOOK_SECRET.trim().startsWith("whsec_"),
    endpoint: `${origin}/api/webhooks/resend`
  });
}

export async function onRequest() {
  return json({ error: "Method not allowed." }, 405);
}
