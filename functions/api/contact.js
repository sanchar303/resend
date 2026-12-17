const RESEND_ENDPOINT = "https://api.resend.com/emails";
const OWNER_EMAIL = "koirala57111@gmail.com";
const SENDER = "Resend Patch <onboarding@resend.dev>";
const MAX_BODY_BYTES = 12_000;
const MAX_MESSAGE_CHARS = 6_000;
const MAX_SUBJECT_CHARS = 160;
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

// Best-effort per-isolate throttling. For public production use, also add
// a Cloudflare WAF rate-limit rule for POST /api/contact.
const buckets = new Map();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_SENDS = 3;

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, max-age=0",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
      ...extraHeaders
    }
  });
}

function isSameOrigin(request) {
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

function getApiKey(rawValue) {
  let key = typeof rawValue === "string" ? rawValue.trim() : "";

  // Recover from common copy/paste mistakes without ever exposing the key.
  key = key.replace(/^Bearer\s+/i, "").trim();
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1).trim();
  }
  return key;
}

function allowRequest(request) {
  const ip = request.headers.get("cf-connecting-ip") || "local-development";
  const now = Date.now();
  const current = buckets.get(ip);

  if (!current || now - current.startedAt >= WINDOW_MS) {
    buckets.set(ip, { startedAt: now, count: 1 });
  } else if (current.count >= MAX_SENDS) {
    const retryAfter = Math.max(1, Math.ceil((WINDOW_MS - (now - current.startedAt)) / 1000));
    return { allowed: false, retryAfter };
  } else {
    current.count += 1;
  }

  if (buckets.size > 1500) {
    for (const [key, value] of buckets) {
      if (now - value.startedAt >= WINDOW_MS) buckets.delete(key);
    }
  }
  return { allowed: true };
}

async function readBody(request) {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > MAX_BODY_BYTES) throw new Error("Your message is too large.");

  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
    throw new Error("Your message is too large.");
  }

  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    throw new Error("The message could not be read. Please try again.");
  }
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function validate(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("Please complete the form and try again.");
  }

  if (typeof body.website === "string" && body.website.trim()) {
    return { spam: true };
  }

  const email = typeof body.email === "string" ? body.email.trim() : "";
  const subjectInput = typeof body.subject === "string" ? body.subject.trim() : "";
  const message = typeof body.message === "string" ? body.message.trim() : "";

  if (!EMAIL_RE.test(email) || email.length > 254) {
    throw new Error("Enter a valid email address.");
  }
  if (subjectInput.length > MAX_SUBJECT_CHARS || /[\r\n]/.test(subjectInput)) {
    throw new Error("Keep the subject under 160 characters.");
  }
  if (!message) throw new Error("Write a message before sending.");
  if (message.length > MAX_MESSAGE_CHARS) {
    throw new Error("Your message is too long. Please keep it under 6,000 characters.");
  }

  const subject = subjectInput || "New message from Resend Patch";
  const safeEmail = escapeHtml(email);
  const safeMessage = escapeHtml(message).replace(/\r\n|\r|\n/g, "<br>");
  const text = `New message from Resend Patch\n\nFrom: ${email}\n\n${message}`;
  const html = `<!doctype html><html><body style="margin:0;padding:32px 18px;background:#eef1f4;font-family:Arial,Helvetica,sans-serif;color:#192633"><div style="max-width:640px;margin:0 auto;padding:30px;background:#ffffff;border:1px solid #dce2e7;border-radius:12px"><p style="margin:0 0 24px;font-size:14px;font-weight:700;letter-spacing:1px;color:#26394b">RESEND PATCH</p><p style="margin:0 0 7px;font-size:13px;color:#5d6b79">FROM</p><p style="margin:0 0 24px;font-size:16px"><a href="mailto:${safeEmail}" style="color:#26394b;text-decoration:underline">${safeEmail}</a></p><div style="height:1px;background:#e3e8ec;margin:0 0 24px"></div><div style="font-size:16px;line-height:1.75;overflow-wrap:anywhere">${safeMessage}</div></div></body></html>`;

  return {
    spam: false,
    payload: {
      from: SENDER,
      to: [OWNER_EMAIL],
      reply_to: email,
      subject,
      text,
      html
    }
  };
}

function explainResendError(status, result) {
  const providerMessage = typeof result?.message === "string" ? result.message : "";
  const providerName = typeof result?.name === "string" ? result.name : "";
  const combined = `${providerName} ${providerMessage}`.toLowerCase();

  if (status === 401 || combined.includes("api key is invalid") || combined.includes("missing api key")) {
    return "Resend rejected the API key. In Cloudflare Pages, open Settings → Variables and Secrets. Check that the Production secret is named exactly RESEND_API_KEY and contains a current, active key copied from Resend. Paste only the key beginning with re_ — do not include Bearer or extra text — then save and redeploy.";
  }

  if (status === 403 && (combined.includes("testing emails to your own email") || combined.includes("verify a domain"))) {
    return "Resend's testing sender can only send to the email address registered to your Resend account. Make sure your Resend account uses koirala57111@gmail.com. Sending to other inboxes requires a verified sending domain.";
  }

  if (status === 403 && combined.includes("domain is not verified")) {
    return "Resend requires a verified sending domain for this sender. Check the sender domain in your Resend dashboard.";
  }

  if (status === 429) {
    return "Resend is receiving requests too quickly. Please wait a moment and try again.";
  }

  return providerMessage || "Resend could not accept this message. Please check your Resend account and try again.";
}

export async function onRequestPost({ request, env }) {
  if (!isSameOrigin(request)) {
    return json({ error: "This request could not be verified. Refresh the page and try again." }, 403);
  }

  const apiKey = getApiKey(env.RESEND_API_KEY);
  if (!apiKey) {
    return json({ error: "Email delivery is not configured. Add the RESEND_API_KEY secret in Cloudflare Pages and redeploy." }, 503);
  }

  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return json({ error: "Please submit the form normally." }, 415);
  }

  let body;
  try {
    body = await readBody(request);
  } catch (error) {
    return json({ error: error.message }, 400);
  }

  let validated;
  try {
    validated = validate(body);
  } catch (error) {
    return json({ error: error.message }, 400);
  }

  if (validated.spam) return json({ success: true });

  const rate = allowRequest(request);
  if (!rate.allowed) {
    return json({ error: "Please wait a few minutes before sending another message." }, 429, {
      "retry-after": String(rate.retryAfter)
    });
  }

  try {
    const upstream = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
        accept: "application/json"
      },
      body: JSON.stringify(validated.payload)
    });

    const raw = await upstream.text();
    let result;
    try {
      result = raw ? JSON.parse(raw) : {};
    } catch {
      result = {};
    }

    if (!upstream.ok) {
      const friendlyError = explainResendError(upstream.status, result);
      const responseStatus = upstream.status === 401 ? 502 : (upstream.status >= 500 ? 502 : upstream.status);
      return json({ error: friendlyError, code: upstream.status === 401 ? "RESEND_AUTH_FAILED" : "RESEND_SEND_FAILED" }, responseStatus);
    }

    return json({ success: true, id: result.id || null });
  } catch {
    return json({ error: "The email service could not be reached. Please try again." }, 502);
  }
}

export async function onRequestGet() {
  return json({ error: "Method not allowed." }, 405);
}
