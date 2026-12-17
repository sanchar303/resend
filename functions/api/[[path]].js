const API_BASE = "https://api.resend.com";
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_HTML_CHARS = 60_000;
const MAX_TEXT_CHARS = 20_000;
const MAX_SUBJECT_CHARS = 180;
const TEST_RECIPIENT = "delivered@resend.dev";
const TEST_SENDER = "Dispatch <onboarding@resend.dev>";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Best-effort per-isolate throttle for this public test deployment.
// It is not a substitute for durable, account-level rate limiting.
const sendBuckets = new Map();
const RATE_WINDOW_MS = 5 * 60 * 1000;
const MAX_MESSAGES_PER_WINDOW = 4;

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, max-age=0",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
      ...headers,
    },
  });
}

function sameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const requestUrl = new URL(request.url);
    const originUrl = new URL(origin);
    return originUrl.protocol === requestUrl.protocol && originUrl.host === requestUrl.host;
  } catch {
    return false;
  }
}

function checkRateLimit(request, messageCount) {
  const ip = request.headers.get("cf-connecting-ip");
  if (!ip) return { ok: false, retryAfter: 300 };
  const now = Date.now();
  const entry = sendBuckets.get(ip);
  if (!entry || now - entry.startedAt >= RATE_WINDOW_MS) {
    sendBuckets.set(ip, { startedAt: now, count: messageCount });
    return { ok: true };
  }
  if (entry.count + messageCount > MAX_MESSAGES_PER_WINDOW) {
    return { ok: false, retryAfter: Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - entry.startedAt)) / 1000)) };
  }
  entry.count += messageCount;
  // Keep the map bounded in long-lived isolates.
  if (sendBuckets.size > 2000) {
    for (const [key, value] of sendBuckets) {
      if (now - value.startedAt >= RATE_WINDOW_MS) sendBuckets.delete(key);
    }
  }
  return { ok: true };
}

async function readJson(request) {
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > MAX_BODY_BYTES) throw new Error("Request body is too large.");
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) throw new Error("Request body is too large.");
  try { return raw ? JSON.parse(raw) : {}; }
  catch { throw new Error("Request body must be valid JSON."); }
}

function validateMessage(message, index = 0) {
  if (!message || typeof message !== "object" || Array.isArray(message)) {
    throw new Error(`Message ${index + 1} must be an object.`);
  }
  const subject = typeof message.subject === "string" ? message.subject.trim() : "";
  const html = typeof message.html === "string" ? message.html : "";
  const text = typeof message.text === "string" ? message.text : "";
  if (!subject || subject.length > MAX_SUBJECT_CHARS) {
    throw new Error(`Message ${index + 1} needs a subject of 1–${MAX_SUBJECT_CHARS} characters.`);
  }
  if ((!html.trim() && !text.trim()) || html.length > MAX_HTML_CHARS || text.length > MAX_TEXT_CHARS) {
    throw new Error(`Message ${index + 1} needs HTML or text content within the size limits.`);
  }
  // The sender and recipient are server-controlled for Resend's test-sender mode.
  const payload = { from: TEST_SENDER, to: [TEST_RECIPIENT], subject };
  if (html.trim()) payload.html = html;
  if (text.trim()) payload.text = text;
  return payload;
}

function validateSchedule(value) {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new Error("scheduled_at must be an ISO date-time string.");
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw new Error("scheduled_at must be a valid date-time.");
  const now = Date.now();
  if (time <= now + 60_000) throw new Error("Scheduled delivery must be at least one minute in the future.");
  if (time > now + 30 * 86400_000) throw new Error("Scheduled delivery cannot be more than 30 days ahead.");
  return new Date(time).toISOString();
}

async function resendRequest(env, path, method, body, idempotencyKey) {
  if (!env.RESEND_API_KEY) return json({ error: "RESEND_API_KEY is not configured in Cloudflare Pages yet." }, 503);
  const headers = {
    authorization: `Bearer ${env.RESEND_API_KEY}`,
    accept: "application/json",
    "content-type": "application/json",
  };
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  try {
    const upstream = await fetch(`${API_BASE}${path}`, { method, headers, body: JSON.stringify(body) });
    const raw = await upstream.text();
    let data;
    try { data = raw ? JSON.parse(raw) : {}; }
    catch { data = { message: raw || "Resend returned an empty response." }; }
    return json(data, upstream.status);
  } catch {
    return json({ error: "Could not reach Resend. Please try again." }, 502);
  }
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, "");
  const method = request.method.toUpperCase();

  if (path === "/config" && method === "GET") {
    return json({
      senderLabel: TEST_SENDER,
      recipientLabel: TEST_RECIPIENT,
      recipientAddress: TEST_RECIPIENT,
      ready: Boolean(env.RESEND_API_KEY),
    });
  }

  if (path !== "/emails" && path !== "/emails/batch") return json({ error: "Route not found." }, 404);
  if (method !== "POST") return json({ error: "Method not allowed." }, 405, { allow: "POST" });
  if (!sameOrigin(request)) return json({ error: "Cross-origin requests are not allowed." }, 403);
  if (!env.RESEND_API_KEY) return json({ error: "RESEND_API_KEY is not configured in Cloudflare Pages yet." }, 503);

  let body;
  try { body = await readJson(request); }
  catch (error) { return json({ error: error.message }, 400); }

  const idempotencyKey = request.headers.get("Idempotency-Key");
  if (idempotencyKey && (idempotencyKey.length > 256 || !/^[\x21-\x7E]+$/.test(idempotencyKey))) {
    return json({ error: "Idempotency-Key must be a printable string of 1–256 characters." }, 400);
  }

  try {
    if (path === "/emails") {
      const message = validateMessage(body);
      const scheduledAt = validateSchedule(body.scheduled_at);
      if (scheduledAt) message.scheduled_at = scheduledAt;
      const limit = checkRateLimit(request, 1);
      if (!limit.ok) return json({ error: "Please wait before sending more test emails.", retryAfter: limit.retryAfter }, 429, { "retry-after": String(limit.retryAfter) });
      return resendRequest(env, "/emails", "POST", message, idempotencyKey);
    }

    if (!Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > 4) {
      return json({ error: "Test batch send accepts between 1 and 4 messages." }, 400);
    }
    const messages = body.messages.map((message, index) => validateMessage(message, index));
    const limit = checkRateLimit(request, messages.length);
    if (!limit.ok) return json({ error: "Please wait before sending more test emails.", retryAfter: limit.retryAfter }, 429, { "retry-after": String(limit.retryAfter) });
    return resendRequest(env, "/emails/batch", "POST", messages, idempotencyKey);
  } catch (error) {
    return json({ error: error.message || "Invalid email request." }, 400);
  }
}
