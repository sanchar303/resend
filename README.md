# Resend Patch

A public message form powered by Resend and Cloudflare Pages, with a signed Resend webhook receiver and a local PowerShell administration utility.

## Repository structure

```text
resend-patch/
├── functions/
│   └── api/
│       ├── contact.js
│       └── webhooks/
│           ├── resend.js
│           └── status.js
├── public/
│   ├── _headers
│   ├── app.js
│   ├── icon.svg
│   ├── index.html
│   ├── styles.css
│   └── webhooks.js
├── scripts/
│   └── Manage-ResendWebhooks.ps1
├── templates/
│   └── inbox-notification.html
├── .gitignore
├── DEPLOY.md
├── package.json
├── README.md
└── wrangler.toml
```

The PowerShell manager is intentionally in the repository-root `scripts/` folder, **not** in `public/`. Cloudflare Pages publishes only `public/`, so administrative scripts and the local email-template source are not served to visitors.

## Features

- Public contact form with email, optional subject, and plain-text message.
- Sends through the published Resend template ID `326e09df-b67f-49b3-8b2b-ac0ced843c5f`.
- Fixed recipient: `koirala57111@gmail.com`.
- Visitor address is used as `Reply-To`.
- Message and Webhooks navigation sections.
- Signed Resend webhook receiver at `/api/webhooks/resend`.
- HMAC-SHA256 verification using Svix headers and the original raw body.
- Local PowerShell manager for webhook creation, updates, inspection, signing-secret rotation, event attempts, replay, and deletion.
- No Resend Full Access key or webhook signing secret in browser code or the public directory.

## Cloudflare Pages

- Framework preset: None
- Build command: empty
- Build output directory: `public`

Production secrets:

- `RESEND_API_KEY` — Resend Sending Access key used by the public contact form.
- `RESEND_WEBHOOK_SECRET` — signing secret returned by Resend when the webhook is created or rotated.

## Local webhook management

Run from the repository root in Windows PowerShell:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ".\scripts\Manage-ResendWebhooks.ps1"
```

Choose **1. Set up this website** to create or update the webhook. The script prompts for a Resend Full Access key using secure input and copies the signing secret to the clipboard. It does not save either secret to disk. Only non-secret webhook metadata is written to `scripts/resend-webhook-result.json`, which is ignored by Git.

When setting up an existing webhook, the manager rotates its signing secret. After doing so, replace the Cloudflare `RESEND_WEBHOOK_SECRET` value and redeploy. Do not rotate the secret unless you are ready to update Cloudflare as well.

## Email template source

`templates/inbox-notification.html` is the local source copy of the published Resend email template. The live published version is managed in Resend. The Cloudflare contact function uses the fixed published template ID above and passes `SENDER_EMAIL`, `MESSAGE_SUBJECT`, and `MESSAGE_HTML`.

## Checks

```bash
npm run check
```
