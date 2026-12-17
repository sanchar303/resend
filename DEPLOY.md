# Resend Patch 4.0.0

A redesigned, responsive public contact form hosted on Cloudflare Pages. Visitors enter their email address, an optional subject, and a plain-text message. The server sends the message to `koirala57111@gmail.com`, with the visitor's email set as `reply_to` so you can reply directly.

## Interface update

Version 4.0.0 refreshes the entire public interface with a responsive two-column desktop layout, a compact mobile layout, higher-contrast controls, clearer focus and validation states, a message character counter, an accessible sending state, and a custom Resend Patch icon. The three-field form and `/api/contact` delivery contract remain unchanged.

## Email behavior

- Fixed sender: `Resend Patch <onboarding@resend.dev>`
- Fixed recipient: `koirala57111@gmail.com`
- Visitor email: used as `reply_to`, not forged as the sender
- Subject: optional; a default subject is used when blank
- Message: plain text in the form; the server formats it as an HTML email
- The API key is only read by the Cloudflare Pages Function and is never sent to the browser

The Resend shared testing sender can only deliver to the email address registered to your Resend account. For this test setup, the Resend account itself must use `koirala57111@gmail.com`. To send to other recipients, verify a domain you control in Resend and use a sender on that domain.

## GitHub and Cloudflare Pages

1. Extract the ZIP and upload the contents of this folder to the root of a GitHub repository.
2. In Cloudflare, open **Workers & Pages → Create → Pages → Connect to Git** and select the repository.
3. Use these build settings:
   - Framework preset: **None**
   - Root directory: `/`
   - Build command: leave blank
   - Build output directory: `public`
4. Open the Pages project → **Settings → Variables and Secrets**.
5. Add a Production secret:
   - Type: **Secret / Encrypt**
   - Name: `RESEND_API_KEY`
   - Value: paste a current, active Resend Sending Access key
6. Save and trigger a new deployment. Cloudflare applies variable changes to Pages Functions on the next deployment.

No custom domain, Turnstile widget, sender variable, admin account, login, or session secret is required for this testing version.

## Troubleshooting `401 — API key is invalid`

This response comes from Resend, not the browser form. It means Resend did not accept the credential used by the Function. Check all of the following:

- In Resend, open **API Keys** and create a new **Sending Access** key if the previous key was deleted, revoked, inactive, or exposed.
- In Cloudflare, edit the **Production** environment secret for the Pages project that serves the live site.
- The secret name must be exactly `RESEND_API_KEY` (case-sensitive).
- The secret value must be only the key beginning with `re_`. Do not include `Bearer`, quotation marks, spaces, or the variable name.
- Save the secret and trigger a fresh production deployment. A saved secret does not update a deployment that is already running.
- Make sure you are changing the same Cloudflare Pages project and production environment used by the website URL.

The Function trims surrounding whitespace and tolerates an accidental `Bearer ` prefix or matching outer quotes, but the stored value should still be the plain API key.

This repository does not need a `.dev.vars.example` file for GitHub-to-Cloudflare deployment. The live site reads `RESEND_API_KEY` from the Cloudflare Pages Production secret. Never commit `.dev.vars` or a real API key to GitHub. If a real key was ever committed, revoke it in Resend and replace it.

## Other Resend testing restriction

A `403` message about testing emails means the `onboarding@resend.dev` sender can only deliver to the email address registered to the Resend account. Confirm that account email is `koirala57111@gmail.com`. Sending to other recipients requires a verified sender domain.

## Abuse protection

The endpoint checks same-origin requests, validates input, includes a hidden honeypot field, and applies a best-effort per-isolate limit of three messages per ten minutes. This in-memory limit is not globally consistent across Cloudflare isolates. Add a Cloudflare WAF rate-limiting rule for `POST /api/contact` before sharing the public form widely.
