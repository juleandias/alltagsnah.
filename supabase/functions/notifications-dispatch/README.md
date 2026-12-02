# Notification channel dispatcher

This server-side Supabase Edge Function processes the existing notification outbox for email,
WhatsApp Business Cloud API, and Telegram. It re-checks recipient preferences, topic settings,
channel consent, tenant membership, and the linked destination immediately before sending.
External messages use fixed generic text and an authenticated Alltagsnah route. They never
include names, addresses, health details, care notes, or event payloads.

Invoke `notifications-dispatch` on a schedule with the Supabase service-role bearer token and
an optional small JSON body, for example `{ "limit": 25 }`. Keep this token in a scheduler or
Edge Function secret only. The dispatcher has a per-user hourly limit, uses leases and retry
backoff, and records failures in `notification_deliveries`.

## Email (optional)

- `RESEND_API_KEY`
- `RESEND_FROM_EMAIL`
- `NOTIFICATION_PUBLIC_APP_URL` — HTTPS app base URL. Include any deployment path; no credentials,
  query, or fragment.

Email delivery uses the stable delivery UUID as the Resend `Idempotency-Key`.

## WhatsApp Cloud API (optional)

Required Edge Function secrets:

- `WHATSAPP_ACCESS_TOKEN`
- `WHATSAPP_PHONE_NUMBER_ID`
- `WHATSAPP_GRAPH_API_VERSION` — currently supported Meta version in `vNN.N` format.
- `WHATSAPP_TEMPLATE_NAME`
- `WHATSAPP_VERIFICATION_TEMPLATE_NAME`
- `WHATSAPP_TEMPLATE_LANGUAGE` (for example `de`)
- `WHATSAPP_APP_SECRET`
- `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
- `NOTIFICATION_PUBLIC_APP_URL`

Create approved German-language WhatsApp templates before enabling the channel. Without the
supported API version, required credentials, templates, app URL, and webhook verification values,
the WhatsApp channel remains inactive:

- `WHATSAPP_TEMPLATE_NAME`: body has two text parameters in order: a generic category sentence,
  then the full secure Alltagsnah URL.
- `WHATSAPP_VERIFICATION_TEMPLATE_NAME`: body has one text parameter, the six-digit verification code.

Configure the Meta webhook callback URL as
`https://<supabase-project-ref>.supabase.co/functions/v1/whatsapp-status-webhook`, subscribe to
`messages`, and use `WHATSAPP_WEBHOOK_VERIFY_TOKEN`. The callback validates `X-Hub-Signature-256`
with `WHATSAPP_APP_SECRET`; it is the only source that changes a WhatsApp message from `sent`
(accepted by Meta) to `delivered` (confirmed by Meta). Without these real credentials and
approved templates, WhatsApp remains inactive and no delivery is reported.

Phone verification also uses the approved template above with the six-digit code as its only
parameter. Codes expire after ten minutes, are stored only as hashes, and allow at most five
verification attempts.

## Telegram Bot (optional)

Required Edge Function secrets:

- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_BOT_USERNAME` (without `@`)
- `TELEGRAM_WEBHOOK_SECRET` (at least 32 characters)
- `NOTIFICATION_PUBLIC_APP_URL`

The dispatcher calls Telegram `setWebhook` and uses the Supabase Edge Function URL
`/functions/v1/telegram-webhook`. Telegram requests must include the configured secret-token
header. The app creates short-lived, single-use start tokens; only a chat presenting a valid token
is linked to an account. `/stop` disconnects the chat. Unlinked chats receive no account data.

## Safety and delivery semantics

- Missing or invalid channel credentials keep the channel inactive (`not_configured`).
- WhatsApp status is not marked delivered until its signed webhook confirms it.
- Telegram's Bot API has no read receipt; `delivered` means Telegram accepted `sendMessage`.
- WhatsApp and Telegram sends do not retry ambiguous network failures because neither API offers
  an idempotency key for these messages. Explicit rate-limit responses may be retried.
- Use the per-channel connection and consent RPCs from authenticated app routes only; never expose
  service-role credentials or provider tokens in the browser.
