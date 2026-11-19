# Staging report email delivery

The staging Vercel functions handle `POST /api/send-report-email` and
`GET /api/report-email-status` on the same origin. The enqueue endpoint
authorizes access to the patient and report before creating a job in the
staging Supabase database. It returns `202 Accepted` and a job ID. The frontend
shows **Queued** while polling every five seconds for up to ten minutes.

The staging Render worker claims queued jobs, downloads the PDF and attaches
it directly to the email. Local PDFs are first copied into the private
`report-email-attachments` bucket. The worker removes those copies after a
job reaches a terminal state, including recovery after a worker stops on its
last attempt. Failed removals are retried.

Configure a staging-only mail provider on Render. The worker and Stripe
receipts can use the configured staging Brevo provider, or Gmail SMTP for
local development. Free Render instances cannot use Gmail SMTP on port 465.
The worker records patient delivery and any clinic-copy failure separately.
**Sent** means the configured provider accepted the message.

## Deployment prerequisites

Confirm the staging Vercel project, staging Render service, and staging
Supabase database before deploying. Both report-email functions and the
worker must use the same staging database. Configure the staging URL and
service-role key as `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` on a
dedicated staging service, or use the corresponding `STAGING_SUPABASE_`
variables on a service with both database configurations. Set `STAGING_REPORT_BACKEND_URL`
to the confirmed staging Render origin for local PDFs. If that backend routes
by frontend origin, set `STAGING_ORIGIN` to the confirmed staging Vercel origin.

The staging database must have these migrations before deploying this code:

- `supabase/migrations/20261119000000_add_payments_stripe_invoice_id.sql`
- `supabase/migrations/20261119170000_report_email_queue.sql`
- `supabase/migrations/20261119121649_report_email_attachment_cleanup.sql`

The Stripe staging webhook must use Stripe test-mode credentials. A paid
DecodeMyBrain invoice uses the DecodeMyBrain display name and receipt template
when its descriptions, products, or exact brand metadata identify the brand.
Other paid invoices use Limitless Brain Lab. If Stripe cannot resolve branding
signals, the webhook leaves the receipt unclaimed for a retry.

## DNS (already live and correct — verify, don't change)

Current published records for `limitlessbrainlab.com`:

| Type | Name                 | Value |
|------|----------------------|-------|
| TXT  | `@`                  | `v=spf1 include:_spf.google.com ~all` |
| TXT  | `google._domainkey`  | Google Workspace DKIM key (`v=DKIM1; k=rsa; p=…`) |
| TXT  | `_dmarc`             | `v=DMARC1; p=quarantine; adkim=r; aspf=r; rua=mailto:…` |
| MX   | `@`                  | `smtp.google.com` |

Verify any time with:

```bash
dig +short TXT limitlessbrainlab.com            # SPF
dig +short TXT google._domainkey.limitlessbrainlab.com   # DKIM
dig +short TXT _dmarc.limitlessbrainlab.com     # DMARC
```

DKIM for Google Workspace is enabled in the **Google Admin console**
(Apps → Google Workspace → Gmail → Authenticate email), which publishes the
`google._domainkey` record above.

## Code-level anti-spam measures (in the app)

These are applied automatically to every send by `enhanceMailOptions()` /
`patchSendMail()` in `server/index.js`:

- **Multipart:** a plain-text alternative is derived from every HTML body.
- **From display name:** bare addresses are wrapped as `"Limitless Brain Lab" <…>`.
- **`List-Unsubscribe`** header on every message (report/OTP flows set their own).
- **`Reply-To`** applied from `EMAIL_REPLY_TO` when set.
- **No remote images:** the shared footer uses text links for social media (not
  hotlinked icons); the worker embeds the logo and signature as `cid:` attachments.
- **No free-mail address in bodies:** contact copy uses `info@limitlessbrainlab.com`.

## Optional improvements

- Point the DMARC `rua=` to a **monitored inbox** so authentication failures are
  visible (it currently reports to a registrar default address).
- Reputation is built by consistent, wanted mail over time — no code change fixes
  a cold-domain reputation.

## Verify a real send

Send any app email (e.g. password reset or report-ready) to the address shown at
<https://www.mail-tester.com> and confirm **SPF, DKIM, and DMARC all PASS** with a
**9–10/10** score and no "contains remote images" / "reply-to a free address"
penalties. In Gmail, use **Show original** to confirm `SPF: PASS`, `DKIM: PASS`,
`DMARC: PASS`, and that a `List-Unsubscribe` header is present.
