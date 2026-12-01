---
name: Supabase staging migrations from Replit
description: How to reach the user's Supabase staging DB from Replit and apply repo migrations safely.
---

- Staging project ref `fdybsujydkxxyrcszxyf` (user confirmed it is staging, 2026-12-01). Migrations were applied there on 2026-12-01.
- The direct host `db.<ref>.supabase.co` is IPv6-only and unreachable from Replit. Use the Session pooler: host `aws-0-eu-west-1.pooler.supabase.com`, port 5432, user `postgres.<ref>`.
- Password lives in the Replit secret `SUPABASE_DB_PASSWORD`; build the URI in the shell with the password percent-encoded. `SUPABASE_DB_URL` was mistakenly set to the https API URL; don't rely on it.
- Use the npm `supabase` CLI v3 (`./node_modules/.bin/supabase`). The Nix `supabase-cli` (v2) fails to parse `auth.mfa.totp.issuer` in config.toml.
- v3 syntax: `supabase db push --remote="<postgresql uri>" --dry-run`, then `--yes` to apply.
- Onboarding drafts are read through RPCs (`my_onboarding_draft`), not direct table selects; a 42501 on the table is expected.

**Why:** finding the pooler region and the CLI-version issue took several attempts.
**How to apply:** any future schema change for staging: dry run first, then push; delete synthetic QA users afterward.
