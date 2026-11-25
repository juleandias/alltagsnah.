/*
# Fix public provider directory for logged-out visitors

## Plain-English summary
The public provider list and provider service prices were unreadable for visitors who are not
signed in: the existing read rules called membership-check functions that anonymous visitors are
(correctly) not allowed to execute, so every anonymous read failed with a permission error.

## Changes
- `organizations`: the combined SELECT policy is replaced by two policies:
  - "Public reads active organizations" (anon + authenticated): status = 'active'
  - "Members read own organization" (authenticated): is_org_member(id)
- `provider_services`: same split:
  - "Public reads active services" (anon + authenticated): active service of an active organization
  - "Org admins read own services" (authenticated): is_org_admin(organization_id)

## Security
Visibility is unchanged for every role; only the evaluation is fixed. Membership-check
functions remain non-executable for anonymous visitors.
*/

DROP POLICY IF EXISTS "Active organizations are public" ON organizations;
DROP POLICY IF EXISTS "Public reads active organizations" ON organizations;
CREATE POLICY "Public reads active organizations" ON organizations FOR SELECT TO anon, authenticated
USING (status = 'active');
DROP POLICY IF EXISTS "Members read own organization" ON organizations;
CREATE POLICY "Members read own organization" ON organizations FOR SELECT TO authenticated
USING (is_org_member(id));

DROP POLICY IF EXISTS "Active provider services are public" ON provider_services;
DROP POLICY IF EXISTS "Public reads active services" ON provider_services;
CREATE POLICY "Public reads active services" ON provider_services FOR SELECT TO anon, authenticated
USING (active AND EXISTS (SELECT 1 FROM organizations o WHERE o.id = organization_id AND o.status = 'active'));
DROP POLICY IF EXISTS "Org admins read own services" ON provider_services;
CREATE POLICY "Org admins read own services" ON provider_services FOR SELECT TO authenticated
USING (is_org_admin(organization_id));