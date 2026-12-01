/*
  Secure role-specific onboarding drafts.

  Draft data is private to the authenticated account and limited to a
  role-specific field allowlist. Team codes and sensitive identity/tax data
  are never persisted. Finalization reuses existing account-type-checked
  RPCs; provider organizations retain their pending-by-default status.
*/

CREATE TABLE IF NOT EXISTS public.onboarding_drafts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  current_step smallint NOT NULL DEFAULT 0 CHECK (current_step BETWEEN 0 AND 3),
  draft_data jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(draft_data) = 'object'),
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CHECK (
    (status = 'in_progress' AND current_step BETWEEN 0 AND 2 AND completed_at IS NULL)
    OR (status = 'completed' AND current_step = 3 AND completed_at IS NOT NULL AND draft_data = '{}'::jsonb)
  )
);

ALTER TABLE public.onboarding_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.onboarding_drafts FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "Users read only their onboarding draft" ON public.onboarding_drafts;
CREATE POLICY "Users read only their onboarding draft"
  ON public.onboarding_drafts FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.onboarding_clean_data(p_data jsonb, p_role text)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_allowed text[];
  v_key text;
  v_value jsonb;
  v_text text;
  v_max integer;
  v_clean jsonb := '{}'::jsonb;
BEGIN
  IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text) > 16000 THEN
    RAISE EXCEPTION 'Invalid onboarding data';
  END IF;

  v_allowed := CASE p_role
    WHEN 'senior' THEN ARRAY['fullName','phone','street','postalCode','city']
    WHEN 'family' THEN ARRAY['fullName','phone','recipientName','recipientCity']
    WHEN 'helper' THEN ARRAY['fullName','phone']
    WHEN 'provider' THEN ARRAY[
      'fullName','phone','providerName','providerPostalCode',
      'providerCity','providerServiceArea','providerPhone','providerEmail','providerDescription'
    ]
    ELSE NULL
  END;
  IF v_allowed IS NULL THEN RAISE EXCEPTION 'Invalid account type'; END IF;

  FOR v_key, v_value IN SELECT key, value FROM jsonb_each(p_data) LOOP
    IF NOT (v_key = ANY(v_allowed)) THEN RAISE EXCEPTION 'Field not allowed for this account type'; END IF;
    IF jsonb_typeof(v_value) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Invalid onboarding field'; END IF;
    v_text := btrim(v_value #>> '{}');
    v_max := CASE
      WHEN v_key IN ('fullName','recipientName','providerName') THEN 120
      WHEN v_key IN ('phone','providerPhone') THEN 40
      WHEN v_key = 'street' THEN 160
      WHEN v_key IN ('postalCode','providerPostalCode') THEN 10
      WHEN v_key IN ('city','recipientCity','providerCity') THEN 80
      WHEN v_key = 'providerServiceArea' THEN 300
      WHEN v_key = 'providerEmail' THEN 200
      WHEN v_key = 'providerDescription' THEN 1200
      ELSE 0
    END;
    IF char_length(v_text) > v_max THEN RAISE EXCEPTION 'Onboarding field is too long'; END IF;
    IF v_key IN ('postalCode','providerPostalCode') AND v_text <> '' AND v_text !~ '^[0-9]{5}$' THEN
      RAISE EXCEPTION 'Invalid postal code';
    END IF;
    v_clean := v_clean || jsonb_build_object(v_key, v_text);
  END LOOP;

  RETURN v_clean;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.onboarding_clean_data(jsonb, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.my_onboarding_draft()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_draft public.onboarding_drafts%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO v_draft
  FROM public.onboarding_drafts
  WHERE user_id = auth.uid();
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF coalesce((public.my_admin_status()->>'is_admin')::boolean, false) THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'status', v_draft.status,
    'current_step', v_draft.current_step,
    'data', v_draft.draft_data,
    'updated_at', v_draft.updated_at
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.my_onboarding_draft() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_onboarding_draft() TO authenticated;

CREATE OR REPLACE FUNCTION public.save_my_onboarding_draft(p_data jsonb, p_step integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.current_account_type();
  v_data jsonb;
  v_draft public.onboarding_drafts%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF coalesce((public.my_admin_status()->>'is_admin')::boolean, false) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_step IS NULL OR p_step NOT BETWEEN 0 AND 2 THEN RAISE EXCEPTION 'Invalid onboarding step'; END IF;
  v_data := public.onboarding_clean_data(p_data, v_role);

  INSERT INTO public.onboarding_drafts (user_id, current_step, draft_data, status, updated_at)
  VALUES (v_uid, p_step, v_data, 'in_progress', now())
  ON CONFLICT (user_id) DO UPDATE SET
    current_step = EXCLUDED.current_step,
    draft_data = EXCLUDED.draft_data,
    updated_at = now()
  WHERE onboarding_drafts.status = 'in_progress'
  RETURNING * INTO v_draft;

  IF NOT FOUND THEN RAISE EXCEPTION 'Onboarding is already completed'; END IF;
  RETURN jsonb_build_object(
    'status', v_draft.status,
    'current_step', v_draft.current_step,
    'data', v_draft.draft_data,
    'updated_at', v_draft.updated_at
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.save_my_onboarding_draft(jsonb, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_my_onboarding_draft(jsonb, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.complete_my_onboarding(p_data jsonb, p_join_code text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.current_account_type();
  v_data jsonb;
  v_status text;
  v_org uuid;
  v_name text;
  v_phone text;
  v_postal_code text;
  v_city text;
  v_join_code text := upper(btrim(coalesce(p_join_code, '')));
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF coalesce((public.my_admin_status()->>'is_admin')::boolean, false) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT status INTO v_status
  FROM public.onboarding_drafts
  WHERE user_id = v_uid
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Onboarding draft not found'; END IF;
  IF v_status = 'completed' THEN
    RETURN jsonb_build_object('status', 'completed', 'role', v_role);
  END IF;

  v_data := public.onboarding_clean_data(p_data, v_role);
  v_name := btrim(coalesce(v_data->>'fullName', ''));
  v_phone := btrim(coalesce(v_data->>'phone', ''));
  IF char_length(v_name) < 2 OR char_length(v_name) > 120 THEN RAISE EXCEPTION 'Invalid name'; END IF;
  IF length(regexp_replace(v_phone, '[^0-9]', '', 'g')) < 6 OR char_length(v_phone) > 40 THEN RAISE EXCEPTION 'Invalid phone'; END IF;

  UPDATE public.profiles
  SET full_name = v_name, phone = v_phone
  WHERE id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile not found'; END IF;

  IF v_role = 'senior' THEN
    v_postal_code := btrim(coalesce(v_data->>'postalCode', ''));
    v_city := btrim(coalesce(v_data->>'city', ''));
    IF v_postal_code !~ '^[0-9]{5}$' OR char_length(v_city) < 2 THEN RAISE EXCEPTION 'Invalid service area'; END IF;
    PERFORM public.senior_setup_self(
      v_name,
      left(btrim(coalesce(v_data->>'street', '')), 160),
      v_postal_code,
      left(v_city, 80),
      v_phone
    );
  ELSIF v_role = 'family' THEN
    v_name := btrim(coalesce(v_data->>'recipientName', ''));
    v_city := btrim(coalesce(v_data->>'recipientCity', ''));
    IF (v_name = '') <> (v_city = '') THEN RAISE EXCEPTION 'Recipient name and city must be provided together'; END IF;
    IF v_name <> '' THEN
      IF char_length(v_name) < 2 OR char_length(v_city) < 2 THEN RAISE EXCEPTION 'Invalid recipient details'; END IF;
      INSERT INTO public.care_recipients (full_name, city, created_by)
      VALUES (left(v_name, 120), left(v_city, 80), v_uid);
    END IF;
  ELSIF v_role = 'helper' THEN
    IF v_join_code <> '' THEN
      IF char_length(v_join_code) > 20 OR v_join_code !~ '^[A-Z0-9-]{4,20}$' THEN RAISE EXCEPTION 'Invalid team code'; END IF;
      v_org := public.join_organization(v_join_code);
    END IF;
  ELSIF v_role = 'provider' THEN
    v_name := btrim(coalesce(v_data->>'providerName', ''));
    v_city := btrim(coalesce(v_data->>'providerCity', ''));
    v_postal_code := btrim(coalesce(v_data->>'providerPostalCode', ''));
    IF char_length(v_name) < 2 OR char_length(v_city) < 2 THEN RAISE EXCEPTION 'Invalid provider details'; END IF;
    IF v_postal_code <> '' AND v_postal_code !~ '^[0-9]{5}$' THEN RAISE EXCEPTION 'Invalid provider postal code'; END IF;
    IF coalesce(v_data->>'providerEmail', '') <> ''
       AND (v_data->>'providerEmail') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
      RAISE EXCEPTION 'Invalid provider email';
    END IF;
    v_org := public.create_organization(
      left(v_name, 120),
      left(btrim(coalesce(v_data->>'providerDescription', '')), 1200),
      '',
      v_postal_code,
      left(v_city, 80),
      left(btrim(coalesce(v_data->>'providerServiceArea', '')), 300),
      left(btrim(coalesce(v_data->>'providerPhone', '')), 40),
      left(btrim(coalesce(v_data->>'providerEmail', '')), 200)
    );
  ELSE
    RAISE EXCEPTION 'Invalid account type';
  END IF;

  UPDATE public.onboarding_drafts
  SET current_step = 3,
      draft_data = '{}'::jsonb,
      status = 'completed',
      updated_at = now(),
      completed_at = now()
  WHERE user_id = v_uid;

  PERFORM public.log_audit(
    'onboarding.completed',
    'onboarding',
    v_uid,
    v_org,
    jsonb_build_object('role', v_role)
  );

  RETURN jsonb_build_object('status', 'completed', 'role', v_role, 'organization_id', v_org);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.complete_my_onboarding(jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_my_onboarding(jsonb, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.initialize_onboarding_draft()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.onboarding_drafts (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.initialize_onboarding_draft() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_create_onboarding_draft ON auth.users;
CREATE TRIGGER on_auth_user_create_onboarding_draft
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.initialize_onboarding_draft();
