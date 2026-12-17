# Resend Patch 5.0.2

Resend Patch is a public contact form and a private browser-based Resend account workspace, hosted on Cloudflare Pages.

## Two areas, one website

### Public message form

Visitors can send a message by entering their email address, an optional subject, and plain-text message. No account is required. The message is sent to `koirala57111@gmail.com` using the published Resend template `326e09df-b67f-49b3-8b2b-ac0ced843c5f`, and the visitor's address is set as `reply_to`.

### Private management workspace

Open `/manage/` and authenticate with Cloudflare Access One-time PIN. The allow policy is restricted to `koirala57111@gmail.com`. The public form remains open; only account administration requires authentication. There is no app-specific sign-up or password.

The workspace includes Emails, Inboxes, Webhooks, Logs, Templates, Automations, Audiences (via Segments), Contacts, Broadcasts and Events. It also includes an API request composer for nested resource actions.

## Repository structure

```text
resend-patch/
├── functions/
│   └── api/
│       ├── admin/
│       │   └── resend/
│       │       └── [[path]].js
│       ├── contact.js
│       └── webhooks/
│           ├── resend.js
│           └── status.js
├── public/
│   ├── manage/
│   │   ├── index.html
│   │   ├── manage.css
│   │   └── manage.js
│   ├── _headers
│   ├── app.js
│   ├── icon.svg
│   ├── index.html
│   ├── styles.css
│   └── webhooks.js
├── templates/
│   └── inbox-notification.html
├── tests/
│   └── admin-proxy.test.mjs
├── .gitignore
├── DEPLOY.md
├── package.json
├── README.md
└── wrangler.toml
```

There is no PowerShell management utility in this repository. Webhook management, event logs, inboxes, emails, templates, segments, contacts, broadcasts, automations and events are managed from the browser at `/manage/`.

## Cloudflare Pages

- Framework preset: **None**
- Build command: `exit 0`
- Build output directory: `public`

Cloudflare recommends `exit 0` for static HTML projects that use Pages Functions.
- Git integration: connect this repository to your production branch

The `functions/` directory is deployed as Pages Functions.

## Production configuration

Configure these in Cloudflare Pages → Settings → Variables and Secrets. Never commit real values to GitHub.

| Name | Type | Purpose |
|---|---|---|
| `RESEND_API_KEY` | Secret | Sending Access key used by the public message form |
| `RESEND_ADMIN_API_KEY` | Secret | Separate Full Access key used only by the private management proxy |
| `RESEND_WEBHOOK_SECRET` | Secret | Svix signing secret for incoming webhook verification |
`CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` are already defined as non-secret variables in `wrangler.toml` under `[vars]`. Do not add them as dashboard variables for this project.

## Access protection

Protect `/manage/` and `/api/admin/*` with Cloudflare Access. Allow only `koirala57111@gmail.com` and enable One-time PIN. The management Pages Function also verifies the Access JWT signature, issuer, audience, expiration and owner email before forwarding any request to Resend.

Keep the following paths public so visitors can submit the form and Resend can deliver signed webhook events:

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

Do not make `/manage/`, `/manage/*` or `/api/admin/*` public. Follow the Pages-specific `pages.dev` Access instructions in `DEPLOY.md`; Cloudflare documents that `pages.dev` domains require a Pages-specific procedure.

## Resend template

The published contact-notification template is:

```text
Name: Resend Patch - Inbox Notification
Alias: resend-patch-inbox-notification
ID: 326e09df-b67f-49b3-8b2b-ac0ced843c5f
Variables: SENDER_EMAIL, MESSAGE_SUBJECT, MESSAGE_HTML
```

## API proxy

The browser calls `/api/admin/resend/*`. The Pages Function uses `RESEND_ADMIN_API_KEY` server-side, restricts resource roots and methods, requires a valid Cloudflare Access JWT, and returns `Cache-Control: no-store`. It never returns the API key to the browser.

The Audiences navigation item uses `/segments`, since Resend deprecates the older Audiences API. Inbox management operations generally require Full Access.

## Webhook receiver

`POST /api/webhooks/resend` validates the exact raw body and Svix headers using `RESEND_WEBHOOK_SECRET`. Invalid or stale signatures are rejected. Valid events are acknowledged and only minimal event metadata is logged; there is no persistent event-history database in this version.

## Development checks

```bash
npm run check
npm test
```
