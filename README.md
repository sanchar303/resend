# Resend Patch

A public, lightweight message form powered by Resend and Cloudflare Pages. The site has two sections: **Message** for visitors and **Webhooks** for endpoint information and local webhook management tools.

## Features

- Public contact form with email, optional subject, and plain-text message.
- Sends through the published Resend template `326e09df-b67f-49b3-8b2b-ac0ced843c5f`.
- Fixed recipient: `koirala57111@gmail.com`.
- Visitor address is used as `Reply-To`.
- Responsive Message and Webhooks navigation.
- Signed Resend webhook receiver at `/api/webhooks/resend`.
- HMAC-SHA256 verification using Svix headers and the original raw body.
- Local PowerShell manager for webhook creation, updates, inspection, signing-secret rotation, event attempts, replay, and deletion.
- No Resend Full Access key or webhook signing secret in browser code.

## Deploy

Cloudflare Pages settings:

- Framework preset: None
- Build command: empty
- Build output directory: `public`

Keep the existing Production secret `RESEND_API_KEY` for sending contact notifications.

To enable webhook receiving, create the webhook using `scripts/Manage-ResendWebhooks.ps1`, then configure the returned signing secret as the Production secret `RESEND_WEBHOOK_SECRET` in Cloudflare Pages and redeploy.

## Local webhook management

Run from the repository root in Windows PowerShell:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ".\scripts\Manage-ResendWebhooks.ps1"
```

The Full Access key is prompted as secure input and is not written to disk. The script creates or updates the site's endpoint and copies the signing secret to the clipboard. A metadata JSON file may be written locally, but it does not contain secrets and is gitignored.

## Security notes

The Webhooks page is public. It intentionally does not proxy Resend's Full Access management API from the browser. All account management actions stay in the local PowerShell script. The public webhook receiver verifies each delivery and does not expose raw event data or private message details.

No persistent event database is configured. Accepted webhook events are acknowledged and logged with limited metadata to Cloudflare function logs. Full event payloads, attempts, and replay controls are available through Resend and the local manager.
