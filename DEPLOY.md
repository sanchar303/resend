# Resend Patch 4.4.0 — Deployment

## Exact GitHub repository structure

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

**Important:** `scripts/Manage-ResendWebhooks.ps1` must remain outside `public/`. Do not copy it into `public/`. The previous duplicate `public/manage-resend-webhooks.ps1` has been removed. The Webhooks page now displays a copyable PowerShell command instead of linking to a publicly served script.

`templates/inbox-notification.html` is a source copy for version control. It is not part of the public build output. Your live template remains published in Resend.

## Cloudflare Pages settings

- Framework preset: **None**
- Build command: leave empty
- Build output directory: `public`
- Production branch: your GitHub production branch (usually `main`)

## Required Production secrets

Keep these in Cloudflare Pages → Settings → Variables and Secrets. Do not put them in GitHub.

| Name | Purpose |
|---|---|
| `RESEND_API_KEY` | Resend Sending Access key for sending contact notifications |
| `RESEND_WEBHOOK_SECRET` | Webhook signing secret (`whsec_...`) used to verify incoming Resend events |

After changing or adding a secret, trigger a new production deployment.

## Published email template

The contact function uses the published Resend template:

```text
Name: Resend Patch - Inbox Notification
Alias: resend-patch-inbox-notification
ID: 326e09df-b67f-49b3-8b2b-ac0ced843c5f
Status: published
```

Variables: `SENDER_EMAIL`, `MESSAGE_SUBJECT`, `MESSAGE_HTML`.

The fixed recipient is `koirala57111@gmail.com`; the visitor's validated email is set as `reply_to`. The visitor's plain-text message is escaped on the server before being inserted into `MESSAGE_HTML`.

## Webhook endpoint

The receiver URL is generated from the active site origin:

```text
https://resend-patch.pages.dev/api/webhooks/resend
```

If your Pages hostname differs, use the hostname displayed in the Webhooks section.

The receiver verifies the exact raw request body with `svix-id`, `svix-timestamp`, and `svix-signature`. Invalid, missing, or stale signatures are rejected. Accepted events receive HTTP 200 and only minimal event metadata is written to Cloudflare function logs; no event-history database is configured.

## Local PowerShell manager

The manager is part of the GitHub source tree but is not deployed as a public file. From the repository root on Windows, run:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ".\scripts\Manage-ResendWebhooks.ps1"
```

Choose **1. Set up this website** to create or update the Resend webhook. The script asks for a Resend Full Access key using secure input and copies the returned signing secret to the clipboard. The API key and signing secret are not written to files.

The script writes non-secret metadata to `scripts/resend-webhook-result.json`; `.gitignore` excludes it.

**Secret rotation warning:** if the endpoint already exists, choosing **Set up this website** updates the webhook and rotates its signing secret. Immediately replace the Cloudflare `RESEND_WEBHOOK_SECRET` with the newly copied value and redeploy. Do not run this setup action again unless you intend to rotate the secret.

## Webhooks page

The public Webhooks section shows the endpoint, receiver-secret configuration state, subscribed event types, and the local PowerShell command. It does not proxy Full Access API operations from the browser. Visitors cannot list, modify, delete, rotate, or replay your Resend webhooks.

## Local checks

```bash
npm run check
```
