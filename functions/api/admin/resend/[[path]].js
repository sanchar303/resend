const RESEND_API_BASE = "https://api.resend.com";
const ADMIN_EMAIL = "koirala57111@gmail.com";
const MAX_REQUEST_BYTES = 1_000_000;
const ALLOWED_ROOTS = new Set([
  "emails", "webhooks", "logs", "automations", "inboxes", "templates",
  "segments", "contacts", "topics", "broadcasts", "events", "domains",
  "usage", "suppressions", "contact-properties"
]);

let jwksCache = null;
let jwksCacheUntil = 0;

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, max-age=0",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
      ...extraHeaders
    }
  });
}

function base64UrlToBytes(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function decodeJwtPart(value) {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(value)));
}

function normalizeTeamDomain(value) {
  return String(value || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/$/, "")
    .toLowerCase();
}

async function getJwks(teamDomain, forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && jwksCache && jwksCacheUntil > now && jwksCache.domain === teamDomain) return jwksCache.keys;

  const response = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`, {
    headers: { accept: "application/json" },
    cf: { cacheTtl: 300, cacheEverything: true }
  });
  if (!response.ok) throw new Error("Could not retrieve Cloudflare Access signing keys.");

  const payload = await response.json();
  if (!Array.isArray(payload.keys) || payload.keys.length === 0) {
    throw new Error("Cloudflare Access did not return signing keys.");
  }

  jwksCache = { domain: teamDomain, keys: payload.keys };
  jwksCacheUntil = now + 5 * 60 * 1000;
  return payload.keys;
}

async function verifyAccess(request, env) {
  const teamDomain = normalizeTeamDomain(env.CF_ACCESS_TEAM_DOMAIN);
  const audience = String(env.CF_ACCESS_AUD || "").trim();
  if (!teamDomain || !audience) {
    return { ok: false, status: 503, message: "Private management is not configured. Add CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD in Cloudflare Pages." };
  }

  const token = request.headers.get("cf-access-jwt-assertion") || "";
  const parts = token.split(".");
  if (parts.length !== 3) {
    return { ok: false, status: 401, message: "Cloudflare Access authentication is required." };
  }

  try {
    const header = decodeJwtPart(parts[0]);
    const claims = decodeJwtPart(parts[1]);
    if (header.alg !== "RS256" || typeof header.kid !== "string") {
      return { ok: false, status: 401, message: "The Access token algorithm is not accepted." };
    }

    const expectedIssuer = `https://${teamDomain}`;
    const now = Math.floor(Date.now() / 1000);
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== expectedIssuer || !audiences.includes(audience)) {
      return { ok: false, status: 403, message: "This Access session is not authorized for Resend Patch management." };
    }
    if (!Number.isFinite(claims.exp) || claims.exp <= now || (Number.isFinite(claims.nbf) && claims.nbf > now + 30)) {
      return { ok: false, status: 401, message: "Your Cloudflare Access session has expired. Sign in again." };
    }
    const email = typeof claims.email === "string" ? claims.email.toLowerCase() : "";
    if (email !== ADMIN_EMAIL.toLowerCase()) {
      return { ok: false, status: 403, message: "This Resend Patch management account is restricted to the owner." };
    }

    let keys = await getJwks(teamDomain);
    let jwk = keys.find((key) => key.kid === header.kid && key.kty === "RSA");
    if (!jwk) {
      keys = await getJwks(teamDomain, true);
      jwk = keys.find((key) => key.kid === header.kid && key.kty === "RSA");
    }
    if (!jwk) return { ok: false, status: 401, message: "The Access signing key could not be found. Retry your sign-in." };

    const publicKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const signature = base64UrlToBytes(parts[2]);
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", publicKey, signature, signingInput);
    if (!valid) return { ok: false, status: 401, message: "The Cloudflare Access token signature is invalid." };

    return { ok: true, email };
  } catch {
    return { ok: false, status: 401, message: "Cloudflare Access verification failed. Re-authenticate and try again." };
  }
}

function validPathAndMethod(path, method) {
  if (!path || path.length > 700 || path.startsWith("/") || path.endsWith("/")) return false;
  if (!/^[a-zA-Z0-9_/-]+$/.test(path) || path.includes("//") || path.split("/").some((part) => !part || part === "." || part === "..")) return false;

  const segments = path.split("/");
  if (!ALLOWED_ROOTS.has(segments[0])) return false;
  if (segments.length > 12) return false;

  const safeMethods = new Set(["GET", "POST", "PATCH", "DELETE"]);
  if (!safeMethods.has(method)) return false;

  // Read operations are permitted for the selected Resend resource families.
  if (method === "GET") return true;

  // Root-level create operations. Logs and usage are read-only.
  if (segments.length === 1 && method === "POST") {
    return ["emails", "webhooks", "automations", "inboxes", "templates", "segments", "contacts", "topics", "broadcasts", "events", "domains", "suppressions", "contact-properties"].includes(segments[0]);
  }
  if (segments[0] === "logs" || segments[0] === "usage") return false;

  // Mutations are only available below the explicitly supported resource roots.
  return ["emails", "webhooks", "automations", "inboxes", "templates", "segments", "contacts", "topics", "broadcasts", "events", "domains", "suppressions", "contact-properties"].includes(segments[0]);
}

async function readJsonBody(request) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_REQUEST_BYTES) throw new Error("Request body is too large.");
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_REQUEST_BYTES) throw new Error("Request body is too large.");
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("Request body must contain valid JSON.");
  }
}

export async function onRequest({ request, env }) {
  const authorization = await verifyAccess(request, env);
  if (!authorization.ok) return json({ error: authorization.message }, authorization.status);

  const url = new URL(request.url);
  if (request.method !== "GET" && request.method !== "HEAD") {
    const origin = request.headers.get("origin");
    if (!origin || origin !== url.origin) {
      return json({ error: "Cross-origin management requests are not accepted." }, 403);
    }
  }

  const apiKey = typeof env.RESEND_ADMIN_API_KEY === "string" ? env.RESEND_ADMIN_API_KEY.trim() : "";
  if (!apiKey) return json({ error: "Resend management is not configured. Add RESEND_ADMIN_API_KEY as a Cloudflare Production secret." }, 503);

  const prefix = "/api/admin/resend/";
  if (!url.pathname.startsWith(prefix)) return json({ error: "Unknown management route." }, 404);
  let path;
  try {
    path = decodeURIComponent(url.pathname.slice(prefix.length));
  } catch {
    return json({ error: "Invalid resource path." }, 400);
  }

  const method = request.method.toUpperCase();
  if (!validPathAndMethod(path, method)) {
    return json({ error: "This Resend resource or operation is not available through this management console." }, 405);
  }

  let body;
  if (["POST", "PATCH"].includes(method)) {
    const contentType = request.headers.get("content-type") || "";
    if (!contentType.toLowerCase().includes("application/json")) {
      return json({ error: "Management changes must use application/json." }, 415);
    }
    try {
      body = await readJsonBody(request);
    } catch (error) {
      return json({ error: error.message }, 400);
    }
  }

  const upstreamUrl = `${RESEND_API_BASE}/${path}${url.search}`;
  try {
    const upstream = await fetch(upstreamUrl, {
      method,
      headers: {
        authorization: `Bearer ${apiKey}`,
        accept: "application/json",
        ...(body !== undefined ? { "content-type": "application/json" } : {})
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });

    const raw = await upstream.text();
    let payload;
    try {
      payload = raw ? JSON.parse(raw) : {};
    } catch {
      payload = { message: "Resend returned an unreadable response." };
    }

    if (upstream.status === 204) return json({ success: true });
    return json(payload, upstream.status, {
      "x-resend-patch-resource": path.split("/")[0]
    });
  } catch {
    return json({ error: "Could not reach Resend. Check the connection and try again." }, 502);
  }
}
