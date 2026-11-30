# Notification email dispatcher

This Supabase Edge Function sends only consented, generic operational email through the official Resend API. It reads the current email consent and provider rule again immediately before sending. The email contains no customer names, addresses, care notes, or health details. Links lead to authenticated app routes.

The function stays inactive until all of these Supabase Edge Function secrets are configured:

- `RESEND_API_KEY`
- `RESEND_FROM_EMAIL`
- `NOTIFICATION_PUBLIC_APP_URL` — HTTPS app base URL. Include an artifact path if the app is not hosted at `/`; do not add credentials, a query, or a fragment.

Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to the function. Do not put those values in the app or repository.

Invoke `notifications-dispatch` on a schedule with a service-role bearer token and a small JSON body such as `{ "limit": 25 }`. It can also be invoked manually by an authorized server-side scheduler. A missing sender configuration returns `not_configured`; no delivery is reported as successful. Each delivery uses its stable delivery UUID as Resend's `Idempotency-Key`, and automatic/manual retries stop after the provider's 24-hour idempotency window.

The migration schedules missing-service-record and expiring-qualification source checks through `pg_cron` when it is enabled. If `pg_cron` is unavailable in the deployment, call `generate_notification_source_events()` and `apply_notification_retention()` from an authorized server-side scheduler.

WhatsApp Business and Telegram remain disabled. Do not enable them without the official provider setup and the required channel-specific consent or user-initiated connection flow.
