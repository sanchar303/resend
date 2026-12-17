const MAX_BODY_BYTES = 256_000;
const MAX_CLOCK_SKEW_SECONDS = 300;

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

function decodeBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function toBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function constantTimeEqual(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let i = 0; i < left.length; i += 1) {
    difference |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return difference === 0;
}

async function verifySignature({ secret, id, timestamp, signatureHeader, rawBody }) {
  if (!secret || !secret.startsWith("whsec_") || !id || !timestamp || !signatureHeader) return false;

  const timestampNumber = Number(timestamp);
  if (!Number.isFinite(timestampNumber)) return false;
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestampNumber) > MAX_CLOCK_SKEW_SECONDS) return false;

  let secretBytes;
  try {
    secretBytes = decodeBase64(secret.slice("whsec_".length));
  } catch {
    return false;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    secretBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signedPayload = `${id}.${timestamp}.${rawBody}`;
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(signedPayload)
  );
  const expected = toBase64(new Uint8Array(signature));

  // Svix may send multiple space-separated signatures during secret rotation.
  const candidates = signatureHeader.split(/\s+/).filter(Boolean);
  return candidates.some((candidate) => {
    const comma = candidate.indexOf(",");
    if (comma < 0 || candidate.slice(0, comma) !== "v1") return false;
    return constantTimeEqual(candidate.slice(comma + 1), expected);
  });
}

export async function onRequestPost({ request, env }) {
  const secret = typeof env.RESEND_WEBHOOK_SECRET === "string"
    ? env.RESEND_WEBHOOK_SECRET.trim()
    : "";

  if (!secret) {
    return json({ error: "Webhook receiver is not configured." }, 503);
  }

  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > MAX_BODY_BYTES) return json({ error: "Payload too large." }, 413);

  // Verify the exact raw request body. Do not parse and stringify before verification.
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).length > MAX_BODY_BYTES) {
    return json({ error: "Payload too large." }, 413);
  }

  const svixId = request.headers.get("svix-id") || "";
  const svixTimestamp = request.headers.get("svix-timestamp") || "";
  const svixSignature = request.headers.get("svix-signature") || "";

  let verified = false;
  try {
    verified = await verifySignature({
      secret,
      id: svixId,
      timestamp: svixTimestamp,
      signatureHeader: svixSignature,
      rawBody
    });
  } catch {
    verified = false;
  }

  if (!verified) return json({ error: "Invalid webhook signature." }, 400);

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return json({ error: "Invalid JSON payload." }, 400);
  }

  if (!event || typeof event.type !== "string" || !event.type) {
    return json({ error: "Webhook event type is missing." }, 400);
  }

  // Keep operational logs deliberately minimal: never log recipient addresses,
  // message subjects, message bodies, or the raw webhook payload.
  console.log(JSON.stringify({
    action: "resend_webhook_accepted",
    webhookMessageId: svixId,
    eventType: event.type,
    eventCreatedAt: typeof event.created_at === "string" ? event.created_at : null
  }));

  return json({ received: true });
}

export async function onRequest() {
  return json({ error: "Method not allowed." }, 405);
}
