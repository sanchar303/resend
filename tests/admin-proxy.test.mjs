import test from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../functions/api/admin/resend/[[path]].js";


const b64url = (value) => Buffer.from(value).toString("base64url");

async function createAccessToken(pair, jwk, claims) {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT", kid: jwk.kid }));
  const payload = b64url(JSON.stringify(claims));
  const input = `${header}.${payload}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    pair.privateKey,
    new TextEncoder().encode(input)
  );
  return `${input}.${Buffer.from(signature).toString("base64url")}`;
}

async function setup() {
  const pair = await crypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256"
  }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  jwk.kid = crypto.randomUUID();
  jwk.alg = "RS256";
  jwk.use = "sig";
  return { pair, jwk };
}

const env = {
  RESEND_ADMIN_API_KEY: "mock-resend-admin-key-not-real",
  CF_ACCESS_TEAM_DOMAIN: "test-team.cloudflareaccess.com",
  CF_ACCESS_AUD: "test-access-app-audience"
};

function accessClaims(email = "koirala57111@gmail.com", teamDomain = "test-team.cloudflareaccess.com", aud = "test-access-app-audience") {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: `https://${teamDomain}`,
    aud: [aud],
    email,
    iat: now,
    nbf: now - 5,
    exp: now + 300
  };
}

test("allows the owner with a valid Cloudflare Access JWT and proxies to Resend", async () => {
  const { pair, jwk } = await setup();
  const token = await createAccessToken(pair, jwk, accessClaims());
  const originalFetch = globalThis.fetch;
  let resendCalled = false;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.includes("/cdn-cgi/access/certs")) {
      return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
    }
    if (url === "https://api.resend.com/emails?limit=10") {
      resendCalled = true;
      assert.equal(init.headers.authorization, `Bearer ${env.RESEND_ADMIN_API_KEY}`);
      return new Response(JSON.stringify({ data: [{ id: "email_123" }] }), { status: 200 });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  try {
    const request = new Request("https://resend-patch.pages.dev/api/admin/resend/emails?limit=10", {
      headers: { "cf-access-jwt-assertion": token }
    });
    const response = await onRequest({ request, env });
    assert.equal(response.status, 200);
    assert.equal(resendCalled, true);
    assert.deepEqual((await response.json()).data, [{ id: "email_123" }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects a different email address before calling Resend", async () => {
  const { pair, jwk } = await setup();
  const token = await createAccessToken(pair, jwk, accessClaims("intruder@example.com"));
  const originalFetch = globalThis.fetch;
  let resendCalled = false;
  globalThis.fetch = async (input) => {
    if (String(input).includes("/cdn-cgi/access/certs")) {
      return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
    }
    resendCalled = true;
    return new Response("{}", { status: 200 });
  };
  try {
    const request = new Request("https://resend-patch.pages.dev/api/admin/resend/webhooks", {
      headers: { "cf-access-jwt-assertion": token }
    });
    const response = await onRequest({ request, env });
    assert.equal(response.status, 403);
    assert.equal(resendCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects requests without an Access JWT", async () => {
  const request = new Request("https://resend-patch.pages.dev/api/admin/resend/templates");
  const response = await onRequest({ request, env });
  assert.equal(response.status, 401);
});

test("rejects paths outside the Resend resource allowlist", async () => {
  const { pair, jwk } = await setup();
  const testDomain = "test-team-4.cloudflareaccess.com";
  const testEnv = { ...env, CF_ACCESS_TEAM_DOMAIN: testDomain };
  const token = await createAccessToken(pair, jwk, accessClaims("koirala57111@gmail.com", testDomain));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    if (String(input).includes("/cdn-cgi/access/certs")) {
      return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
    }
    throw new Error("Resend should not be called for a denied path.");
  };
  try {
    const request = new Request("https://resend-patch.pages.dev/api/admin/resend/api-keys", {
      headers: { "cf-access-jwt-assertion": token }
    });
    const response = await onRequest({ request, env: testEnv });
    assert.equal(response.status, 405);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
