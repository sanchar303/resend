# Resend Patch 5.0.2 — Deployment

Resend Patch now contains two distinct experiences:

- The public message form stays available to everyone without an account.
- The Resend management workspace lives at `/manage/` and is restricted to `koirala57111@gmail.com` using Cloudflare Access email one-time PIN.

The Full Access Resend key is held only by a Cloudflare Pages Function. It is never shipped to the browser.

## 1. GitHub repository

Upload the contents of this project folder to the root of your GitHub repository. Do not place the project inside an extra nested folder. There is no PowerShell manager or local webhook setup script in this project.

## 2. Cloudflare Pages build settings

| Setting | Value |
|---|---|
| Framework preset | None |
| Build command | `exit 0` |
| Build output directory | `public` |
| Production branch | `main` (or your branch) |

The repository includes Pages Functions under `functions/`. For a static site with Pages Functions, Cloudflare recommends `exit 0` as the build command so Pages Functions are included in the deployment.

## 3. Configure Cloudflare Production secrets

The two non-secret Cloudflare Access values are already configured in `wrangler.toml` under `[vars]`:

- `CF_ACCESS_TEAM_DOMAIN = "koirala57111.cloudflareaccess.com"`
- `CF_ACCESS_AUD = "d3cca375c9ed36f11997e78a120655a8b423e3ecb5237248e321651e4740975a"`

Because this project uses Wrangler configuration as its source of truth, do not add or edit these two plain-text variables in the Cloudflare dashboard. Commit changes to `wrangler.toml` and deploy through GitHub.

Configure only the encrypted Production secrets in Cloudflare Pages. Keep the existing secrets:

| Name | Type | Purpose |
|---|---|---|
| `RESEND_API_KEY` | Secret | Sending Access key for the public contact form |
| `RESEND_WEBHOOK_SECRET` | Secret | Resend Svix signing secret for incoming webhook events |

Add these management secrets:

| Name | Type | Purpose |
|---|---|---|
| `RESEND_ADMIN_API_KEY` | Secret | A separate Resend Full Access key used only by the private management API |

Do not put any real key, signing secret, or Access token in GitHub. Never use a Sending Access key for `RESEND_ADMIN_API_KEY`; inbox and other management operations require Full Access.

## 4. Protect the management workspace with Cloudflare Access

The message form and Resend's webhook receiver must remain public. The management UI and management API must be private. The app independently verifies the Cloudflare Access JWT, its signature, issuer, expiry, audience, and exact owner email.

### Enable Access for the Pages hostname

For a `pages.dev` project, Cloudflare's Pages-specific procedure is required:

1. In Cloudflare, open **Workers & Pages** and select the `resend-patch` Pages project.
2. Open **Settings → General** and enable the Access policy for the Pages hostname/preview deployments as described in Cloudflare's Pages known-issues guide.
3. Open **Zero Trust → Access → Applications**, edit the application Cloudflare created for the Pages hostname, and configure its production hostname rather than leaving an unintended wildcard.
4. Set the Allow policy to the single email address `koirala57111@gmail.com`. Enable **One-time PIN** as the identity provider.
5. If you use a custom domain as well as `resend-patch.pages.dev`, protect that hostname separately with an Access application.

Cloudflare Pages' `pages.dev` Access setup differs from a normal domain setup. Follow the current Pages-specific instructions here: https://developers.cloudflare.com/pages/platform/known-issues/#enable-access-on-your-pagesdev-domain

### Keep only these paths public

If you use Cloudflare Access public path overrides for a hostname-wide application, add only these exact public paths:

```text
/
/styles.css
/app.js
/webhooks.js
/icon.svg
/api/contact
/api/webhooks/resend
/api/webhooks/status
```

The listed paths are public because they serve the open message form and the Resend webhook. **Do not** add `/manage/`, `/manage/*`, `/api/admin/*`, or any other management path as a public override. Public path overrides bypass Access checks for the matching paths.

After saving the Access app, test in a private/incognito browser:

- `/` loads without an Access prompt.
- `/api/contact` remains callable by the public form.
- `/api/webhooks/resend` accepts Resend's signed POSTs.
- `/manage/` requires the owner email's one-time PIN.
- `/api/admin/resend/emails` without a valid Access session returns 401.
- A different email address is denied even if it obtains an Access session.

The Access team domain and AUD tag supplied for this project are already stored in `wrangler.toml` under `[vars]`. The API function independently validates both values. If you ever recreate the Access application or change teams, update those two values in `wrangler.toml` and redeploy.

## 5. Deploy

Commit and push the repository to GitHub. Cloudflare Pages deploys automatically. After adding or changing variables/secrets or Access settings, trigger a fresh production deployment if needed.

## 6. Open the in-site management workspace

Visit:

```text
https://resend-patch.pages.dev/manage/
```

Authenticate through Cloudflare Access using `koirala57111@gmail.com`. There is no separate Resend Patch sign-up system or app password; Cloudflare sends the one-time PIN. The public message form remains anonymous.

The management workspace includes:

- **Overview** — account snapshot and recent email activity.
- **Emails** — list, inspect, send, retrieve scheduled messages, cancel scheduled messages, and inspect attachments where permitted.
- **Inboxes** — manage inbound mailboxes and inspect threads, messages, labels and drafts. Most inbox management endpoints require Full Access.
- **Webhooks** — create, list, inspect, update, delete, rotate signing secrets, inspect event history and attempts, and replay events.
- **Logs** — list and inspect Resend API request logs. Logs are read-only.
- **Templates** — create, inspect, update, publish, duplicate and delete templates.
- **Automations** — manage workflows and inspect runs.
- **Audiences** — uses Resend **Segments**, because the legacy Audiences API is deprecated.
- **Contacts** — manage contacts, subscription topics and segment membership.
- **Broadcasts** — create, inspect, update, schedule and send broadcasts. Confirm content and recipients before send actions.
- **Events** — define and manage event resources used by automations.

For less common nested actions, use the in-site API request composer. It lets you enter the Resend API path, HTTP method and JSON body. This is still a browser-based workflow; the PowerShell manager is no longer needed. Resend validates operation-specific fields and account permissions.

## 7. Webhook receiver

The receiver endpoint is:

```text
https://resend-patch.pages.dev/api/webhooks/resend
```

The receiver validates Resend's raw-body Svix signature using `RESEND_WEBHOOK_SECRET`, rejects invalid or stale signatures, acknowledges verified events, and logs only minimal metadata. It does not save full webhook payloads to a database. Detailed event history and replay are managed through the authenticated in-site Webhooks section.

## 8. API access notes

- The website's Full Access key is never exposed to frontend JavaScript.
- Every management API request must pass Cloudflare Access JWT verification and the owner-email check.
- The older Resend Audiences API is deprecated; this console uses Segments.
- Logs are read-only.
- Some nested operations require the request composer and resource-specific JSON.
- Inbox listing and most inbox thread-management operations need Full Access, not a Sending Access key.
- A successful API call depends on the feature being enabled for your Resend account and the relevant account-level permissions.

## 9. Checks

Run locally with Node.js:

```bash
npm run check
npm test
```

The tests cover Access JWT verification, owner-email restriction, rejection without a token, and API path allowlisting. They do not replace a live test against your Resend account.
