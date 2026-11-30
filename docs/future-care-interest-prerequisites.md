# Future-care interest form

The public form is a **default-off interest intake**, not a care request, booking, matching flow, or directory of available facilities. Its categories are possible future topics only; they do not verify a service, provider partnership, or available place.

## Enablement gate

The `future_care_interest` feature flag is seeded with `enabled = false` and `maturity = planned`. The existing admin flag RPC rejects enabling a `planned` flag. Do not change that maturity until all of the following are documented and approved:

- A named operating owner and response process exist for each supported category.
- A documented operating process defines triage, contact timing, escalation, and closure.
- Relevant provider partnerships are confirmed, including the locations and services they actually cover.
- Privacy/legal review approves the notice, consent language, care-level handling, retention period, and deletion process.
- A restricted staff workflow exists to review, contact, and close submissions without implying a placement or availability.
- Abuse controls, rate limits, and synthetic end-to-end tests are verified in authorized staging.

After prerequisites are met, a separate reviewed migration may move the flag out of `planned`; an administrator can then enable it through the audited feature-flag control.

## Data and access

The submission table has no facility, provider, match, or booking reference. Client roles cannot read or write it directly. A security-definer RPC accepts submissions only when the feature flag is enabled, validates required fields and consent, checks a honeypot, and limits repeat submissions using the contact method. The optional care level is stored only with separate explicit consent. The RPC returns only a receipt identifier.

The table is service-role-only until an approved staff review workflow is built. No customer submissions should be accepted while the flag remains planned.
