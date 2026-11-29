# Project memory

## Product intent & audience

- Platform for managing sensitive family, senior, and service-provider information (care coordination, bookings, appointments, documents).
- Six user roles: visitor, senior, family, provider, helper, platform administrator.
- Multi-tenant with tenant isolation and per-care-recipient data scoping.
- German-language UI (routes like `/konto-bestaetigt`, `/passwort-neu`; labels like "Virenprüfung erforderlich").

## Brand personality & voice

- Security-first, technically precise, production-grade emphasis.
- Reports are structured and evidence-based; avoids claiming success without verification.

## Visual design & UX direction

- Stack: Next.js App Router, Tailwind CSS, shadcn/ui, Lucide React icons.
- 58 routes/pages in production build.
- Security headers emitted: CSP, HSTS, nosniff, frame-deny, referrer policy, permissions policy, COOP.
- CSP currently allows inline scripts (Next.js nonce limitation).
- Unused UI components (calendar, carousel, charts) compile but no page uses them yet.

## Decisions, constraints & rationale

- **Framework versions:** Next.js 16.4.6, React 19.3, ESLint 9; Supabase client libraries updated to match. Dependency advisories went from 19 (1 critical, 14 high) to 0.
- **Auth/session:** Supabase Auth with DB-backed session existence checks on every database and storage request; no custom crypto. Old access tokens revoked immediately on logout/sign-out-others/password change.
- **MFA lockout:** Per-IP progressive limits (5/15min, 10/1hr, 20/24hr) + account ceiling (50/24hr). Signed-in devices never locked. Warning after 3 failed codes. Replay rejection maintained.
- **Document uploads:** Quarantine-first; server-side magic-byte validation (PDF, PNG, JPEG only). Rejects truncated, wrong-size, or script-containing PDFs. Served as `attachment` downloads only. Storage private, scoped per care recipient. Malware scan integration via `MALWARE_SCAN_URL`/`MALWARE_SCAN_TOKEN`; status "not configured" never "clean".
- **RLS policies and business logic preserved** across all roles; 79/79 cross-role access checks passed (ID swapping for care recipients, bookings, appointments, documents, paths, orgs, join codes, invites, admin functions).
- **Hosting:** Netlify (HTTPS, custom domain, HSTS preload pending).

## Open questions & assumptions

- **Refresh-token reuse:** Supabase dashboard setting "Detect and revoke compromised refresh tokens" (~10s reuse interval) + JWT expiry ≤15min still required; not fixable in code alone.
- **Cached file downloads:** residual risk of up to 1hr cached access after logout; shortening JWT lifetime recommended.
- **Email flows unverified:** confirmation, password reset, link expiry, single-use, redirects, enumeration protection — no test inbox available; email confirmation requires dashboard toggle.
- **Backup restore unverified:** no restore drill into separate environment performed.
- **Staging scans pending:** OWASP ZAP, browser E2E, CSP browser validation, TLS/cert, HTTP→HTTPS redirect — no staging deployment available.
- **Malware scanner:** external API required before enabling "Virenprüfung erforderlich" flag.
- **PDF validation:** may reject legitimate PDFs containing automatic actions.
- **Lockout cross-network separation:** only tested from one IP address.