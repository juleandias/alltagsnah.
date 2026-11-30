# Production Security Readiness — Stages 4–6

**Reviewed:** 2026-12-01  
**Overall result:** **Not verified for production.** No active Replit deployment or configured Supabase staging project was available during this review. This report distinguishes code evidence from hosted controls that could not be tested.

## Results

| Area | Status | Evidence and limitations |
| --- | --- | --- |
| HTTPS and TLS | **Not verified in production** | Replit documentation says published apps receive managed HTTPS/TLS. The deployment service reported no active deployment, so no production certificate or endpoint could be checked. The development preview responded over HTTPS; this does not prove production configuration. |
| HTTP-to-HTTPS behavior | **Not verified** | The preview's plain-HTTP port did not accept the probe. Replit documentation confirms HTTPS for published apps, but this review did not observe whether an HTTP request redirects on a published URL. |
| Response security headers | **Implemented; locally tested** | `next.config.js` sets CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and COOP. HSTS is now emitted only in production builds, not on the development preview. A config test checks both modes. Production response headers remain unverified because there is no deployment. |
| Content Security Policy | **Implemented with a documented tradeoff** | `unsafe-eval` is limited to development. Production still allows `unsafe-inline` scripts; replacing it safely requires nonce-based CSP and dynamic rendering in Next.js, which changes static rendering and caching. That broader change was not made in this readiness task. |
| Email verification and recovery | **Partially implemented; hosted settings not verified** | The registration UI waits for email confirmation and includes resend/reset flows. Supabase's hosted email-confirmation setting, SMTP delivery, redirect allowlist, expiry, and single-use behavior were not testable without a configured project and synthetic inbox. |
| Sessions and refresh-token rotation | **Application controls implemented; hosted behavior not verified** | Migrations check whether the JWT's session still exists and gate authenticated database/RPC access. Supabase's dashboard rotation/reuse settings and replay behavior across tabs/devices were not tested. |
| MFA and brute-force controls | **Application controls implemented; hosted behavior not verified** | The local config enables TOTP enrollment and verification. Database guards check ended sessions, recent TOTP reuse, and progressive attempts by network and account. No real Supabase Auth session was available to prove these guards in operation. The time-based replay heuristic can also reject two legitimate TOTP sign-ins close together; this needs staging verification. |
| Upload validation and quarantine | **Code reviewed; scanner not verified** | The Edge Function checks actual PDF/PNG/JPEG signatures, basic structure, file size, and active PDF content. Storage reads require an `available` document. A malware scanner is optional and was not shown as configured; when the feature flag is off, a structurally valid file may become available with `malware_scan_status = not_configured`. That is not a clean scan result and must not be described as virus-free. |
| Document download links | **60-second lifetime in code; revocation behavior not staging-tested** | New signed-link requests are subject to the current storage policy, and the client requests a 60-second URL. A previously issued signed URL can remain usable for up to 60 seconds after logout or access revocation; this differs from a file already downloaded. |
| Database permissions and role isolation | **Code reviewed; staging matrix not verified** | The project has RLS, server-side role checks, and per-request MFA gates. Static review and repository tests do not prove behavior against real role accounts or the hosted schema. |
| Backups and restoration | **Not verified** | No Supabase project or restore test was available. Supabase documents that database backups do not include Storage API objects, so document-object recovery needs a separate plan and test. |
| Automated security scans | **Passed locally** | Dependency audit: 0 reported vulnerabilities. SAST: 0 findings. Privacy/dataflow scan: 0 findings. These scans do not verify hosted settings or runtime behavior. |
| Build and type checks | **Blocked** | `npm test` passes, but `npm run typecheck` and `npm run build` fail because `jszip` is declared in the manifests but is missing from the installed workspace. This is tracked separately under Task #26 (Complete provider team scheduling). |

## Safe code change made

HSTS was previously sent by the local Next.js development server as well as production. It is now restricted to production, where the app response should use HTTPS. `max-age=31536000` remains, and `includeSubDomains` is not enabled. The production header still needs to be confirmed on a published deployment.

## Manual checks required before a production-readiness claim

1. **Publish or configure an authorized staging deployment.** Use the URL returned by Replit Publishing; none was available in this review. Replit documents automatic HTTPS/TLS for published apps. On that URL, inspect the certificate, response headers, and the actual HTTP-to-HTTPS behavior. Do not infer results from the development preview.
2. **Check Supabase email authentication.** In the Supabase project dashboard, open **Authentication → Sign In / Providers → Email** and verify **Confirm Email** is enabled. Configure the project Site URL and exact HTTPS redirect allowlist under **Authentication → URL Configuration**. Configure a real SMTP sender and test confirmation, resend, password recovery, expired links, and invalid links with synthetic accounts and a test inbox.
3. **Check sessions and refresh-token reuse.** Open **Authentication → Sessions**. Confirm refresh-token rotation is enabled and record the hosted reuse interval and access-token lifetime. Supabase's CLI configuration documentation lists a 10-second default reuse interval; verify the hosted value rather than assuming it matches. Test immediate and delayed replay, simultaneous refreshes, multiple tabs, multiple devices, logout, password changes, and “sign out all other devices.”
4. **Check hosted MFA enforcement.** Open **Authentication → Multi-Factor** and confirm TOTP enrollment and challenge/verification are enabled. Confirm the required MFA policy for administrators and other roles matches the intended access model, then test enrollment, challenge, recovery, replay, and lockout behavior with synthetic users.
5. **Verify backups and recovery safely.** In **Database → Backups**, record the available backup schedule and retention for the actual project. Restore a backup into a separate test project, never over production, and separately verify recovery of private Storage objects and database metadata.
6. **Run the role and document tests in staging.** Apply the repository migrations to the authorized test project, then test visitor, senior, family, provider, helper, and administrator access with synthetic accounts. Include cross-tenant reads, revoked access, expired helper access, quarantined files, and the 60-second signed-link window.

## References

- [Replit Publishing](https://docs.replit.com/learn/projects-and-artifacts/replit-deployments)
- [Supabase Auth general configuration](https://supabase.com/docs/guides/auth/general-configuration)
- [Supabase user sessions](https://supabase.com/docs/guides/auth/sessions)
- [Supabase Auth MFA](https://supabase.com/docs/guides/auth/auth-mfa)
- [Supabase CLI configuration](https://supabase.com/docs/guides/local-development/cli/config)
- [Supabase backups](https://supabase.com/docs/guides/platform/backups)
- [Next.js Content Security Policy](https://nextjs.org/docs/app/guides/content-security-policy)
