const RESEND_ENDPOINT = "https://api.resend.com/emails";
const OWNER_EMAIL = "koirala57111@gmail.com";
const SENDER = "Resend Patch <onboarding@resend.dev>";
const MAX_BODY_BYTES = 12_000;
const MAX_MESSAGE_CHARS = 6_000;
const MAX_SUBJECT_CHARS = 160;
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

// Best-effort per-isolate throttling. Cloudflare may run multiple isolates,
// so add a Cloudflare WAF rate-limit rule before making this a high-traffic form.
const buckets = new Map();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_SENDS = 3;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, max-age=0",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin"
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
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) throw new Error("Your message is too large.");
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

  // Hidden honeypot field. Human visitors leave this empty.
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
  const html = `<!doctype html><html><body style="margin:0;padding:32px 18px;background:#f4f5f6;font-family:Arial,Helvetica,sans-serif;color:#202a35"><div style="max-width:640px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #e3e6e9;border-radius:12px"><p style="margin:0 0 22px;font-size:12px;letter-spacing:1.5px;font-weight:700;color:#697482">RESEND PATCH</p><p style="margin:0 0 8px;font-size:13px;color:#707b87">FROM</p><p style="margin:0 0 24px;font-size:15px"><a href="mailto:${safeEmail}" style="color:#24364a;text-decoration:underline">${safeEmail}</a></p><div style="height:1px;background:#e8ebee;margin:0 0 22px"></div><div style="font-size:15px;line-height:1.75;overflow-wrap:anywhere">${safeMessage}</div></div></body></html>`;

  return {
    email,
    subject,
    payload: {
      from: SENDER,
      to: [OWNER_EMAIL],
      reply_to: [email],
      subject,
      text,
      html
    }
  };
}

export async function onRequestPost({ request, env }) {
  if (!isSameOrigin(request)) return json({ error: "This request could not be verified. Refresh the page and try again." }, 403);
  if (!env.RESEND_API_KEY) return json({ error: "Email delivery is not configured yet. Please try again later." }, 503);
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

  // Reply quietly to likely automated honeypot submissions.
  if (validated.spam) return json({ success: true });

  const rate = allowRequest(request);
  if (!rate.allowed) {
    return json({ error: "Please wait a few minutes before sending another message." }, 429);
  }

  try {
    const upstream = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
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
      const upstreamMessage = typeof result.message === "string" ? result.message : "Email service rejected the message.";
      return json({ error: upstreamMessage }, upstream.status >= 500 ? 502 : upstream.status);
    }

    return json({ success: true, id: result.id || null });
  } catch {
    return json({ error: "The email service could not be reached. Please try again." }, 502);
  }
}

export async function onRequestGet() {
  return json({ error: "Method not allowed." }, 405);
}
