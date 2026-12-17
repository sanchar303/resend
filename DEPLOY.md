# Resend Patch 4.3.0

Resend Patch is a public contact form hosted on Cloudflare Pages. Visitors enter an email address, optional subject, and plain-text message. Messages are delivered to `koirala57111@gmail.com` using the published Resend template. The visitor email is set as `reply_to`.

## Existing email template

The contact function uses the published Resend template ID:

```text
326e09df-b67f-49b3-8b2b-ac0ced843c5f
```

The template alias is `resend-patch-inbox-notification`. Its variables are `SENDER_EMAIL`, `MESSAGE_SUBJECT`, and `MESSAGE_HTML`.

## Webhooks section

The site now includes a **Webhooks** navigation section. It displays the receiver endpoint, checks whether the webhook signing secret is configured, lists the subscribed email events, and provides the local PowerShell manager.

The receiver endpoint is:

```text
https://resend-patch.pages.dev/api/webhooks/resend
```

Change the base hostname if you deploy to a different Pages hostname or custom domain. The page derives the displayed endpoint from the active site origin.

### What the webhook receiver does

- Accepts POST requests from Resend at `/api/webhooks/resend`.
- Reads the exact raw request body before parsing JSON.
- Verifies the `svix-id`, `svix-timestamp`, and `svix-signature` headers using the Resend signing secret and HMAC-SHA256.
- Rejects missing, invalid, or stale signatures.
- Acknowledges valid events with HTTP 200.
- Writes a minimal event type / timestamp receipt to Cloudflare function logs. It does not log recipient addresses, subjects, message bodies, or raw event payloads.
- Does not expose event payloads or webhook-management operations through the public website.

Detailed event records, delivery attempts, and replay actions remain accessible through the Resend account and the local PowerShell manager. No private Resend API key is ever sent to the browser.

### Configure the webhook

1. Deploy the project to Cloudflare Pages.
2. Open the site's **Webhooks** navigation section and copy the endpoint shown there.
3. Download or run `scripts/Manage-ResendWebhooks.ps1` from a local Windows machine. It can create or update the webhook for this website.
4. The script copies the signing secret to the clipboard after setup. In Cloudflare Pages → Settings → Variables and Secrets → Production, add an encrypted secret named `RESEND_WEBHOOK_SECRET` and paste the copied value.
5. Redeploy the Pages project. Re-open the Webhooks section; the status should show **Configured**.

The script prompts for a Resend Full Access API key through a secure input. It does not save the API key or signing secret to disk. It writes `scripts/resend-webhook-result.json` with only the webhook ID, endpoint, subscribed events, status, and update timestamp.

To run from the project root in Windows PowerShell:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ".\scripts\Manage-ResendWebhooks.ps1"
```

The script includes actions to:

- Create/update the site's webhook.
- List and retrieve webhooks.
- Update endpoint, subscribed events, and enabled/disabled status.
- Rotate a webhook signing secret.
- List webhook events and retrieve a specific event.
- List delivery attempts and replay an event.
- Delete a webhook after explicit confirmation.

Use a fresh Full Access key for the local manager. Do not put it in GitHub, website code, or Cloudflare Pages. The website's existing `RESEND_API_KEY` remains a separate Sending Access secret used only by the contact form.

## Security architecture

The public Webhooks page intentionally does not expose Resend's Full Access Webhooks API. Anyone can visit this site, so exposing list/update/delete/rotate/replay routes would let visitors control your Resend account. Those operations run locally in PowerShell instead.

The webhook receiver uses only `RESEND_WEBHOOK_SECRET` to authenticate incoming Resend deliveries. The signing secret is not an API key and cannot manage your Resend account.

## Deploy

1. Replace the files in the GitHub repository with the contents of this project.
2. Connect the repository to Cloudflare Pages.
3. Use Framework preset **None**, no build command, and `public` as the build output directory.
4. Keep the existing Production secret `RESEND_API_KEY` configured.
5. To activate webhook receiving, add the Production secret `RESEND_WEBHOOK_SECRET` as described above.
6. Trigger a new deployment after changing Cloudflare secrets.

No KV, D1, Durable Object, or other storage binding is required. The project acknowledges verified events and keeps only minimal sanitized information in Cloudflare function logs; it does not maintain an event-history database.

## Checks

```bash
npm run check
```
