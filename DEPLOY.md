# Dispatch — Resend test email studio

A no-account, no-login Cloudflare Pages email studio. This simplified test deployment uses Resend's shared test sender and routes every message to Resend’s **`delivered@resend.dev`** test address. This simulates a successful delivery event; it does not send an actual message to a Gmail inbox. It does not need a custom domain or Turnstile configuration.

## What you need to know

- The sender is fixed as `Dispatch <onboarding@resend.dev>`.
- The recipient is fixed server-side as `delivered@resend.dev` (Resend test simulator).
- This is Resend test-sender mode. It cannot send to arbitrary recipients. To send to other people, verify a domain in Resend and change the server-side sender/recipient policy.
- The API key is never included in GitHub files or browser code.
- Only single-email and small batch sending are exposed. Account history, metrics, attachments, cancellation, sharing, and other privileged endpoints are not exposed.
- A basic per-IP in-memory throttle is included as a best-effort test safeguard. It is not durable or sufficient protection for a production public mail service.

## 1. Upload to GitHub

Upload the contents of this folder to the repository root. Keep the `functions/` folder beside `public/`, `package.json`, and `wrangler.toml`.

```text
repository/
├── .dev.vars.example
├── .gitignore
├── DEPLOY.md
├── package.json
├── wrangler.toml
├── functions/
│   └── api/
│       └── [[path]].js
└── public/
    ├── index.html
    ├── app.js
    ├── styles.css
    └── _headers
```

## 2. Connect Cloudflare Pages

1. Open **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
2. Select the GitHub repository.
3. Framework preset: **None**.
4. Root directory: `/`.
5. Build command: leave blank.
6. Build output directory: `public`.
7. Save and deploy.

Cloudflare Pages detects the root-level `functions/` directory automatically.

## 3. Add one Cloudflare secret (required)

Cloudflare must hold the Resend key as an encrypted secret. This cannot safely be skipped or committed to GitHub.

After the Pages project has been created, open **Workers & Pages → your project → Settings → Variables and Secrets → Add**.

- Type: **Secret**
- Name: `RESEND_API_KEY`
- Value: a fresh Resend **Sending access** API key

Save it and trigger a new deployment. No sender variable, Turnstile key, admin password, session secret, or `.dev.vars` file is needed for GitHub deployment.

Alternatively, with Wrangler already authenticated, run:

```bash
npx wrangler pages secret put RESEND_API_KEY --project-name dispatch-public-email-studio
```

Paste the new key when prompted.

## 4. Local development (optional)

Requires Node.js 20+.

```bash
npm install
copy .dev.vars.example .dev.vars
```

Edit `.dev.vars` and replace the placeholder with a fresh Resend Sending Access key, then run:

```bash
npm run dev
```

Never commit `.dev.vars`; it is ignored by `.gitignore`.

## Resend key safety

Do not put an API key in `public/`, `app.js`, `index.html`, `wrangler.toml`, `.dev.vars.example`, or any committed file. A key pasted into chat or a public repository should be considered exposed and revoked. Use a restricted Sending Access key, not Full Access.

## Test limitations

Resend documents `delivered@resend.dev` as a test recipient for simulating successful delivery. It does not send a real email to Gmail. To send actual emails to `koirala57111@gmail.com` or other recipients, verify a domain in Resend, then update the sender and recipient policy in `functions/api/[[path]].js` and add proper public-service abuse controls.
