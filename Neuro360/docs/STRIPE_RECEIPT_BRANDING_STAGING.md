# Stripe Receipt Branding — Staging

## Scope

`invoice.payment_succeeded` sends an app-generated receipt after recording a
paid invoice. This controls the app email only; it does not change receipts
sent directly by Stripe.

Staging targets:

- Vercel project `limitlessbrainlab`: <https://limitlessbrainlab-eight.vercel.app>
- Render backend `limitlessbrainlab-backend`: <https://limitlessbrainlab-backend.onrender.com>
- Supabase project: `puzdgwtprcpaaxxwkwtk`

The staging webhook must use Stripe test-mode credentials. Live-mode invoice
events are ignored by the staging receipt handler.

## Branding behavior

- An invoice whose description, product name/description, or exact `brand` or
  `project` metadata identifies `DecodeMyBrain` uses the DecodeMyBrain sender
  name and receipt content. It has no Limitless Brain Lab logo, dashboard link,
  or shared LBL footer.
- Other invoices use the Limitless Brain Lab receipt template.
- If Stripe cannot resolve product details needed to classify an invoice, the
  webhook returns an error before claiming the receipt, so Stripe can retry.
- Invoice recording is idempotent by Stripe invoice ID; webhook redelivery
  must not create another payment row or another receipt.

## Staging database

These migrations are present in this checkout and already recorded in staging:

- `20261119000000_add_payments_stripe_invoice_id`
- `20261119170000_report_email_queue`
- `20261119121649_report_email_attachment_cleanup`

The Stripe invoice migration adds the unique invoice ID used for idempotent
payment recording. The report-email migrations create the queue and private
attachment cleanup function.

## Staging verification

After the staging code deploys, use only a Stripe test customer and a staging
test inbox. Verify both a DecodeMyBrain invoice and an LBL invoice, then resend
the same webhook event and confirm each invoice has one payment row and one
customer receipt. Do not use live payments or production customers.

The staging Render service uses its configured Brevo SMTP provider. Direct
Gmail SMTP is blocked on its free plan; the Gmail app password is not needed by
the current staging mail path. Do not route staging receipts through production
mail credentials or the production mail relay.
