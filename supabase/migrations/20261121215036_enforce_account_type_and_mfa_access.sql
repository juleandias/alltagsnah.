/*
# Enforce account types and second-factor sign-in on the database

## Why
Each area of the app (family, senior, provider, helper, admin) was only protected by a frontend check
that the user was signed in. The database authorized by relationship (creator / invite / membership)
but never by account type, so e.g. a provider or senior account could open the family area and
create relatives, or a family account could join a helper team.

## Changes
1. New helper functions
   - `mfa_satisfied()`: true when the session has completed the second factor (aal2) OR the user
     has no verified authenticator.
   - `current_account_type()`: the caller's account type, or NULL when the second factor is still
     outstanding. All role checks build on it, so they fail closed during a half-finished sign-in.
   - `my_admin_status()`: tells the admin area whether the caller is a platform admin and whether
     the second factor is complete (needed to show "set up MFA first").
2. Modified functions
   - `can_access_recipient`, `can_manage_recipient`: additionally require a family or senior account.
   - `is_org_admin`: requires a provider account. `is_org_member`: provider or helper account.
   - `is_platform_admin`: now requires a completed second factor (aal2). Admin MFA is mandatory.
   - `create_organization`: provider accounts only. `join_organization`: helper accounts only.
   - `accept_recipient_invite`: family accounts only. `senior_setup_self`: uses the new helper.
3. Policies on `care_recipients`
   - INSERT now requires a family account; SELECT/DELETE use the account-type-aware helpers.
4. Restrictive "second factor required" policies (SELECT/INSERT/UPDATE/DELETE) on every public
   table and on storage objects for the `authenticated` role. Users who enrolled an authenticator
   cannot read or write anything until they complete the code step (blocks password-reset and
   half-completed sign-in sessions from bypassing MFA).

## Notes
1. Existing rows are untouched; no data is removed.
2. Account type is still not writable by users (column privileges unchanged).
3. Idempotent: functions use CREATE OR REPLACE, policies are dropped before being created.
*/

CREATE OR REPLACE FUNCTION public.mfa_satisfied()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2'
OR NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = auth.uid() AND f.status = 'verified');
$$;
REVOKE EXECUTE ON FUNCTION public.mfa_satisfied() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mfa_satisfied() TO authenticated;

CREATE OR REPLACE FUNCTION public.current_account_type()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT p.account_type FROM profiles p WHERE p.id = auth.uid() AND mfa_satisfied();
$$;
REVOKE EXECUTE ON FUNCTION public.current_account_type() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_account_type() TO authenticated;

CREATE OR REPLACE FUNCTION public.can_access_recipient(p_recipient uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT coalesce(current_account_type() IN ('family','senior'), false) AND (
EXISTS (SELECT 1 FROM care_recipients WHERE id = p_recipient AND created_by = auth.uid())
OR EXISTS (SELECT 1 FROM recipient_access WHERE recipient_id = p_recipient AND user_id = auth.uid()));
$$;

CREATE OR REPLACE FUNCTION public.can_manage_recipient(p_recipient uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT coalesce(current_account_type() IN ('family','senior'), false) AND (
EXISTS (SELECT 1 FROM care_recipients WHERE id = p_recipient AND created_by = auth.uid())
OR EXISTS (SELECT 1 FROM recipient_access WHERE recipient_id = p_recipient AND user_id = auth.uid() AND permission = 'manage'));
$$;

CREATE OR REPLACE FUNCTION public.is_org_admin(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT coalesce(current_account_type() = 'provider', false) AND EXISTS (SELECT 1 FROM organization_members
WHERE organization_id = p_org AND user_id = auth.uid() AND role IN ('owner','staff'));
$$;

CREATE OR REPLACE FUNCTION public.is_org_member(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT coalesce(current_account_type() IN ('provider','helper'), false) AND EXISTS (SELECT 1 FROM organization_members
WHERE organization_id = p_org AND user_id = auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT auth.uid() IS NOT NULL
AND coalesce(auth.jwt()->>'aal', '') = 'aal2'
AND EXISTS (SELECT 1 FROM platform_admins WHERE user_id = auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.my_admin_status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT jsonb_build_object(
'is_admin', auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM platform_admins WHERE user_id = auth.uid()),
'mfa_ok', coalesce(auth.jwt()->>'aal', '') = 'aal2');
$$;
REVOKE EXECUTE ON FUNCTION public.my_admin_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_admin_status() TO authenticated;

CREATE OR REPLACE FUNCTION public.create_organization(p_name text, p_description text, p_street text, p_postal_code text, p_city text, p_service_area text, p_phone text, p_email text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
v_uid uuid := auth.uid();
v_base text;
v_slug text;
v_id uuid;
BEGIN
IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
IF coalesce(current_account_type(), '') <> 'provider' THEN RAISE EXCEPTION 'Not authorized'; END IF;
IF EXISTS (SELECT 1 FROM organization_members WHERE user_id = v_uid AND role = 'owner') THEN
RAISE EXCEPTION 'Already owns an organization';
END IF;
IF p_name IS NULL OR char_length(trim(p_name)) < 2 OR char_length(p_name) > 120 THEN
RAISE EXCEPTION 'Invalid name';
END IF;
v_base := lower(trim(p_name));
v_base := replace(replace(replace(replace(v_base, 'ä', 'ae'), 'ö', 'oe'), 'ü', 'ue'), 'ß', 'ss');
v_base := trim(both '-' from regexp_replace(v_base, '[^a-z0-9]+', '-', 'g'));
IF v_base = '' THEN v_base := 'anbieter'; END IF;
v_slug := v_base;
WHILE EXISTS (SELECT 1 FROM organizations WHERE slug = v_slug) LOOP
v_slug := v_base || '-' || substr(md5(gen_random_uuid()::text), 1, 4);
END LOOP;
INSERT INTO organizations (name, slug, description, street, postal_code, city, service_area, phone, email, created_by)
VALUES (trim(p_name), v_slug, left(coalesce(p_description, ''), 2000), left(coalesce(p_street, ''), 200),
left(coalesce(p_postal_code, ''), 10), coalesce(nullif(trim(p_city), ''), 'Rheine'),
left(coalesce(p_service_area, ''), 300), left(coalesce(p_phone, ''), 40), left(coalesce(p_email, ''), 200), v_uid)
RETURNING id INTO v_id;
INSERT INTO organization_members (organization_id, user_id, role) VALUES (v_id, v_uid, 'owner');
RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.join_organization(p_code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_org uuid;
BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
IF coalesce(current_account_type(), '') <> 'helper' THEN RAISE EXCEPTION 'Not authorized'; END IF;
SELECT id INTO v_org FROM organizations
WHERE join_code = upper(trim(p_code)) AND status IN ('pending','active');
IF v_org IS NULL THEN RAISE EXCEPTION 'Invalid code'; END IF;
INSERT INTO organization_members (organization_id, user_id, role)
VALUES (v_org, auth.uid(), 'helper')
ON CONFLICT (organization_id, user_id) DO NOTHING;
RETURN v_org;
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_recipient_invite(p_code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
v_recipient uuid;
v_permission text;
v_creator uuid;
BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
IF coalesce(current_account_type(), '') <> 'family' THEN RAISE EXCEPTION 'Not authorized'; END IF;
UPDATE recipient_invites SET used_at = now(), used_by = auth.uid()
WHERE code = upper(trim(p_code)) AND used_at IS NULL AND expires_at > now() AND created_by <> auth.uid()
RETURNING recipient_id, permission, created_by INTO v_recipient, v_permission, v_creator;
IF v_recipient IS NULL THEN RAISE EXCEPTION 'Invite invalid'; END IF;
INSERT INTO recipient_access (recipient_id, user_id, permission, granted_by)
VALUES (v_recipient, auth.uid(), v_permission, v_creator)
ON CONFLICT (recipient_id, user_id) DO UPDATE SET permission = EXCLUDED.permission;
RETURN v_recipient;
END;
$$;

CREATE OR REPLACE FUNCTION public.senior_setup_self(p_full_name text, p_street text, p_postal_code text, p_city text, p_phone text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
IF coalesce(current_account_type(), '') <> 'senior' THEN RAISE EXCEPTION 'Not authorized'; END IF;
SELECT id INTO v_id FROM care_recipients WHERE self_user_id = auth.uid();
IF v_id IS NOT NULL THEN RETURN v_id; END IF;
IF length(trim(coalesce(p_full_name, ''))) < 2 THEN RAISE EXCEPTION 'Invalid name'; END IF;
IF coalesce(p_postal_code, '') !~ '^[0-9]{5}$' THEN RAISE EXCEPTION 'Invalid postal code'; END IF;
IF length(trim(coalesce(p_city, ''))) < 2 THEN RAISE EXCEPTION 'Invalid city'; END IF;
INSERT INTO care_recipients (full_name, street, postal_code, city, phone, care_level, notes, created_by, self_user_id)
VALUES (left(trim(p_full_name), 120), left(trim(coalesce(p_street, '')), 160), p_postal_code,
left(trim(p_city), 80), left(trim(coalesce(p_phone, '')), 40), 'none', '', auth.uid(), auth.uid())
RETURNING id INTO v_id;
RETURN v_id;
END;
$$;

DROP POLICY IF EXISTS "Users create own recipients" ON public.care_recipients;
CREATE POLICY "Users create own recipients" ON public.care_recipients FOR INSERT TO authenticated
WITH CHECK (created_by = auth.uid() AND (SELECT public.current_account_type()) = 'family');

DROP POLICY IF EXISTS "Family and booked providers read recipients" ON public.care_recipients;
CREATE POLICY "Family and booked providers read recipients" ON public.care_recipients FOR SELECT TO authenticated
USING (can_access_recipient(id) OR provider_has_recipient(id));

DROP POLICY IF EXISTS "Creators delete recipients" ON public.care_recipients;
CREATE POLICY "Creators delete recipients" ON public.care_recipients FOR DELETE TO authenticated
USING (created_by = auth.uid() AND (SELECT public.current_account_type()) IN ('family','senior'));

DO $$
DECLARE t record;
BEGIN
FOR t IN
  SELECT 'public' AS s, tablename AS n FROM pg_tables WHERE schemaname = 'public'
  UNION ALL SELECT 'storage', 'objects'
LOOP
  EXECUTE format('DROP POLICY IF EXISTS mfa_required_select ON %I.%I', t.s, t.n);
  EXECUTE format('CREATE POLICY mfa_required_select ON %I.%I AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.mfa_satisfied()))', t.s, t.n);
  EXECUTE format('DROP POLICY IF EXISTS mfa_required_insert ON %I.%I', t.s, t.n);
  EXECUTE format('CREATE POLICY mfa_required_insert ON %I.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.mfa_satisfied()))', t.s, t.n);
  EXECUTE format('DROP POLICY IF EXISTS mfa_required_update ON %I.%I', t.s, t.n);
  EXECUTE format('CREATE POLICY mfa_required_update ON %I.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING ((SELECT public.mfa_satisfied())) WITH CHECK ((SELECT public.mfa_satisfied()))', t.s, t.n);
  EXECUTE format('DROP POLICY IF EXISTS mfa_required_delete ON %I.%I', t.s, t.n);
  EXECUTE format('CREATE POLICY mfa_required_delete ON %I.%I AS RESTRICTIVE FOR DELETE TO authenticated USING ((SELECT public.mfa_satisfied()))', t.s, t.n);
END LOOP;
END $$;
