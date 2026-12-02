---
name: Supabase Edge imports
description: Workaround for Supabase CLI remote bundles that fail to resolve npm modules in Edge Functions.
---

When deploying Edge Functions, pin `@supabase/supabase-js` to an `esm.sh` URL with `?target=deno` if the remote worker cannot resolve the CLI-bundled `npm:` package. The pinned URL passed `deno check` and booted successfully in the hosted Edge Runtime.

**Why:** Supabase CLI v3.4.0 resolved `npm:@supabase/supabase-js@2` through local `node_modules`, then the hosted worker failed to find that package under its compiled runtime directory, even though local Deno type-checking passed.

**How to apply:** If hosted Edge logs show a boot-time `MODULE_NOT_FOUND` for a `npm:` import, switch that function to a pinned `https://esm.sh/@supabase/supabase-js@<version>?target=deno` import, run `deno check`, redeploy with approval, and verify a live request.
