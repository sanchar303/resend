# Resend Patch

A simple, public contact form hosted on Cloudflare Pages. Visitors enter their email address, an optional subject, and a message. The server sends the message to `koirala57111@gmail.com`; the visitor's address is set as `reply_to`, so you can reply directly.

## Email behavior

- Fixed sender: `Resend Patch <onboarding@resend.dev>`
- Fixed recipient: `koirala57111@gmail.com`
- Visitor email: used as `reply_to`, not as the actual `from` address
- Subject: optional; a default subject is used when blank
- Message: plain text input, formatted into an HTML email by the server
- The Resend API key is only read by the Cloudflare Pages Function and is never sent to the browser.

The Resend shared testing sender can only deliver to the email address associated with your Resend account. This setup will work only when `koirala57111@gmail.com` is the email address on that Resend account. To receive messages at another address or use a custom sender, verify a domain you control in Resend and update the server constants in `functions/api/contact.js`.

## GitHub and Cloudflare Pages

1. Extract the ZIP and upload the contents of this folder to the root of a GitHub repository.
2. In Cloudflare, open **Workers & Pages → Create → Pages → Connect to Git** and select the repository.
3. Use these build settings:
   - Framework preset: **None**
   - Root directory: `/`
   - Build command: leave blank
   - Build output directory: `public`
4. After the first deployment, open the Pages project settings and add one encrypted secret:
   - Type: **Secret**
   - Name: `RESEND_API_KEY`
   - Value: a newly generated Resend **Sending Access** key
5. Save and trigger a new deployment.

No domain, Turnstile widget, sender variable, admin account, login, or session secret is required for this test setup.

## Local development (optional)

Requires Node.js 20+.

```bash
npm install
copy .dev.vars.example .dev.vars
```

Put a Resend Sending Access key in `.dev.vars`, then run:

```bash
npm run dev
```

Never commit `.dev.vars` to GitHub.

## Public form protection

The endpoint checks same-origin requests, validates input, includes a hidden bot-trap field, and applies a best-effort per-IP limit of three messages per ten minutes per running isolate. This in-memory limit is not globally consistent across Cloudflare isolates. Before promoting the form or sharing it widely, configure a Cloudflare WAF rate-limiting rule for `POST /api/contact`.
