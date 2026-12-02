---
name: Supabase project routing
description: Supabase CLI target status and connection quirks; verify the target before writes.
---

- The only visible project ref, `fdybsujydkxxyrcszxyf`, was identified by Supabase CLI as `production` on 2026-12-02. Earlier notes that called it staging are stale. Do not use it for staging tests or writes.
- As of 2026-12-02, values named `STAGING_SUPABASE_*` still resolved to that production ref. Names alone do not prove environment identity; no separate staging project was visible to the CLI.
- The direct host `db.<ref>.supabase.co` is IPv6-only and unreachable from Replit. The Session pooler host is `aws-0-eu-west-1.pooler.supabase.com`, port 5432, user `postgres.<ref>`.
- Password lives in the Replit secret `SUPABASE_DB_PASSWORD`; build the URI in the shell with the password percent-encoded. `SUPABASE_DB_URL` was mistakenly set to the https API URL; don't rely on it.
- Use the npm `supabase` CLI v3 (`./node_modules/.bin/supabase`). The Nix `supabase-cli` (v2) fails to parse `auth.mfa.totp.issuer` in config.toml.
- v3 syntax: `supabase db push --remote="<postgresql uri>" --dry-run`, then `--yes` to apply.
- Onboarding drafts are read through RPCs (`my_onboarding_draft`), not direct table selects; a 42501 on the table is expected.

**Why:** CLI output identified the only visible project as production, and later STAGING-prefixed connection values resolved to the same ref. Writing based on variable names alone risks changing live data.
**How to apply:** Before any remote test or migration, list projects and branches, compare the project refs from the API URL and database URI, and confirm the target is labeled staging. Use an isolated project for synthetic accounts, files, and policy tests.
