# Resend Patch 4.2.0

A public contact form hosted on Cloudflare Pages. Visitors enter their email, an optional subject, and a plain-text message. Messages are delivered to `koirala57111@gmail.com` using your **published Resend email template**. The visitor email is set as `reply_to`.

## Resend template integration

The Pages Function sends the email with Resend's `template` request field. It no longer generates the message's email design inline. The code references the actual published Resend template ID returned by your setup script:

```text
326e09df-b67f-49b3-8b2b-ac0ced843c5f
```

The template alias in Resend is `resend-patch-inbox-notification`. The backend uses the immutable template ID above to avoid ambiguity.

The template must be **published**, not left as a draft. Its HTML must use these exact variables (triple braces):

```handlebars
{{{SENDER_EMAIL}}}
{{{MESSAGE_SUBJECT}}}
{{{MESSAGE_HTML}}}
```

Define the matching variables in Resend's template editor:

- `SENDER_EMAIL` — string
- `MESSAGE_SUBJECT` — string
- `MESSAGE_HTML` — string

`MESSAGE_HTML` is built on the server from the visitor's plain text. HTML-sensitive characters are escaped before line breaks are converted to `<br>` tags. This is safe to insert with triple braces.

The form allows up to 1,800 characters because Resend template string variables have a 2,000-character limit; the server also checks the final escaped HTML variable length before sending.

The Function sets these fields on every request:

- From: `Resend Patch <onboarding@resend.dev>`
- To: `koirala57111@gmail.com` (fixed server-side)
- Reply-To: the visitor's validated email
- Subject: the visitor's subject, or `New message through Resend Patch` if blank
- Template ID: `326e09df-b67f-49b3-8b2b-ac0ced843c5f`

The server overrides the sender and subject defaults in the template request but uses your published template for the actual email body and layout.

## Deploy

The published template ID is already configured in `functions/api/contact.js`; no extra Cloudflare variable is needed for it.

1. Upload the contents of this folder to the root of your GitHub repository.
2. Connect the repository to Cloudflare Pages.
3. Use Framework preset **None**, no build command, and `public` as the build output directory.
4. In Cloudflare Pages → Settings → Variables and Secrets, configure the Production secret `RESEND_API_KEY` with an active Resend Sending Access key.
5. Ensure the Resend template alias above matches exactly and that the template is published.
6. Trigger a new deployment.

No additional Cloudflare environment variable is required for the template alias; it is set in the Pages Function source. No `.dev.vars.example` file is needed for GitHub-to-Cloudflare deployment.

## If the template is not found

The website will display a specific message if Resend returns a template-not-found response. Open Resend → Templates and confirm that the template with alias `resend-patch-inbox-notification` is published and has ID `326e09df-b67f-49b3-8b2b-ac0ced843c5f`. If you recreated the template and Resend gave it a different ID, update `TEMPLATE_ID` near the top of `functions/api/contact.js` and redeploy.

## Security and abuse protection

- The Resend API key is read only by the Cloudflare Pages Function and is never sent to the browser.
- The recipient is fixed server-side to `koirala57111@gmail.com`.
- The visitor email is validated and used as Reply-To, not forged as the sender.
- Visitor text is HTML-escaped before it is inserted into the template.
- The endpoint checks same-origin requests, validates input, includes a hidden honeypot, and applies a best-effort per-isolate rate limit of three messages per ten minutes. Add a Cloudflare WAF rate-limiting rule for `POST /api/contact` before sharing the public form widely.

## Local checks

```bash
npm run check
```
