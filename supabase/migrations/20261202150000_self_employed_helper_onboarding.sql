/*
  Independent helper onboarding and private evidence review.

  Helper drafts remain account-scoped. Evidence stays in the existing private
  documents bucket and must pass the existing document-verify function before
  a reviewer can open it. No tax identifiers or identity documents are collected.
*/

-- Helpers use eleven steps; other account types keep their existing three-step flow.
DO $$
DECLARE
  v_constraint record;
BEGIN
  FOR v_constraint IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.onboarding_drafts'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%current_step%'
        OR pg_get_constraintdef(oid) ILIKE '%status%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.onboarding_drafts DROP CONSTRAINT %I', v_constraint.conname);
  END LOOP;
END $$;

ALTER TABLE public.onboarding_drafts
  ADD CONSTRAINT onboarding_drafts_current_step_check CHECK (current_step BETWEEN 0 AND 11),
  ADD CONSTRAINT onboarding_drafts_status_check CHECK (status IN ('in_progress', 'completed')),
  ADD CONSTRAINT onboarding_drafts_status_step_check CHECK (
    (status = 'in_progress' AND current_step BETWEEN 0 AND 10 AND completed_at IS NULL)
    OR (status = 'completed' AND current_step IN (3, 11) AND completed_at IS NOT NULL AND draft_data = '{}'::jsonb)
  );

CREATE TABLE IF NOT EXISTS public.helper_professional_profiles (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  professional_status text NOT NULL CHECK (professional_status IN (
    'self_employed', 'sole_trader', 'freelancer', 'provider_employee', 'volunteer', 'other'
  )),
  business_name text NOT NULL DEFAULT '',
  other_status_explanation text NOT NULL DEFAULT '',
  service_category_ids uuid[] NOT NULL DEFAULT '{}',
  skills text NOT NULL DEFAULT '',
  qualifications text NOT NULL DEFAULT '',
  service_postal_code text NOT NULL,
  service_city text NOT NULL,
  service_radius_km smallint NOT NULL CHECK (service_radius_km BETWEEN 1 AND 200),
  availability_days text[] NOT NULL DEFAULT '{}',
  availability_notes text NOT NULL DEFAULT '',
  hourly_rate numeric(7,2),
  pricing_notes text NOT NULL DEFAULT '',
  profile_status text NOT NULL DEFAULT 'pending'
    CHECK (profile_status IN ('pending', 'approved', 'changes_requested', 'rejected')),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_note text NOT NULL DEFAULT '',
  submitted_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (service_postal_code ~ '^[0-9]{5}$'),
  CHECK (cardinality(availability_days) BETWEEN 1 AND 7),
  CHECK (
    (professional_status = 'volunteer' AND (hourly_rate IS NULL OR hourly_rate = 0))
    OR (professional_status <> 'volunteer' AND hourly_rate BETWEEN 0.01 AND 500)
  ),
  CHECK (professional_status <> 'sole_trader' OR char_length(btrim(business_name)) >= 2),
  CHECK (professional_status <> 'other' OR char_length(btrim(other_status_explanation)) >= 2)
);

ALTER TABLE public.helper_professional_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.helper_professional_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.helper_professional_profiles TO authenticated;
DROP POLICY IF EXISTS "Helpers and platform admins read helper profiles" ON public.helper_professional_profiles;
CREATE POLICY "Helpers and platform admins read helper profiles"
  ON public.helper_professional_profiles FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_platform_admin());

CREATE TABLE IF NOT EXISTS public.helper_document_requirement_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requirement_key text NOT NULL,
  professional_status text CHECK (professional_status IS NULL OR professional_status IN (
    'self_employed', 'sole_trader', 'freelancer', 'provider_employee', 'volunteer', 'other'
  )),
  service_category_id uuid REFERENCES public.service_categories(id) ON DELETE CASCADE,
  title text NOT NULL,
  explanation text NOT NULL,
  is_required boolean NOT NULL DEFAULT false,
  requires_expiry_date boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  UNIQUE NULLS NOT DISTINCT (requirement_key, professional_status, service_category_id)
);

ALTER TABLE public.helper_document_requirement_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.helper_document_requirement_rules FROM PUBLIC, anon, authenticated;

INSERT INTO public.helper_document_requirement_rules
  (requirement_key, professional_status, title, explanation, is_required)
VALUES
  ('qualification', NULL, 'Qualifikationsnachweis',
   'Optional: ein passender Kurs- oder Qualifikationsnachweis. Das ist keine gesetzliche Anforderung oder Anerkennung.', false),
  ('liability_insurance', NULL, 'Versicherungsnachweis',
   'Optional: ein Nachweis zu einer vorhandenen Versicherung. Diese Plattform gibt keine Versicherungsberatung.', false),
  ('business_supporting_document', 'sole_trader', 'Unterlage zur Tätigkeit',
   'Optional: eine Unterlage, die Ihre Tätigkeit beschreibt. Eine Gewerbeanmeldung wird nicht vorausgesetzt.', false)
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.seed_helper_service_document_rule()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.helper_document_requirement_rules (
    requirement_key, service_category_id, title, explanation, is_required
  ) VALUES (
    'service_evidence', NEW.id, 'Nachweis zur Leistung: ' || left(NEW.name, 100),
    'Optional: ein passender Nachweis zu dieser Leistung. Er ist keine pauschale gesetzliche Anforderung.',
    false
  )
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.seed_helper_service_document_rule() FROM PUBLIC, anon, authenticated;

INSERT INTO public.helper_document_requirement_rules (
  requirement_key, service_category_id, title, explanation, is_required
)
SELECT 'service_evidence', c.id, 'Nachweis zur Leistung: ' || left(c.name, 100),
  'Optional: ein passender Nachweis zu dieser Leistung. Er ist keine pauschale gesetzliche Anforderung.',
  false
FROM public.service_categories c
ON CONFLICT DO NOTHING;

DROP TRIGGER IF EXISTS seed_helper_document_rule_for_service ON public.service_categories;
CREATE TRIGGER seed_helper_document_rule_for_service
  AFTER INSERT ON public.service_categories
  FOR EACH ROW EXECUTE FUNCTION public.seed_helper_service_document_rule();

CREATE TABLE IF NOT EXISTS public.helper_professional_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  helper_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  requirement_rule_id uuid NOT NULL REFERENCES public.helper_document_requirement_rules(id) ON DELETE RESTRICT,
  document_id uuid NOT NULL UNIQUE REFERENCES public.documents(id) ON DELETE CASCADE,
  expires_on date,
  review_status text NOT NULL DEFAULT 'uploaded'
    CHECK (review_status IN ('uploaded', 'under_review', 'verified', 'rejected', 'replacement_required')),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_note text NOT NULL DEFAULT '',
  is_current boolean NOT NULL DEFAULT true,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS helper_professional_documents_one_current_requirement
  ON public.helper_professional_documents(helper_id, requirement_rule_id)
  WHERE is_current;
CREATE INDEX IF NOT EXISTS helper_professional_documents_review_queue
  ON public.helper_professional_documents(review_status, uploaded_at DESC)
  WHERE is_current;

ALTER TABLE public.helper_professional_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.helper_professional_documents FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.helper_professional_documents TO authenticated;
DROP POLICY IF EXISTS "Helpers and platform admins read professional documents" ON public.helper_professional_documents;
CREATE POLICY "Helpers and platform admins read professional documents"
  ON public.helper_professional_documents FOR SELECT TO authenticated
  USING (helper_id = auth.uid() OR public.is_platform_admin());

-- A registered document belongs either to a family recipient or to one helper, never both.
ALTER TABLE public.documents ALTER COLUMN recipient_id DROP NOT NULL;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS helper_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.documents DROP CONSTRAINT IF EXISTS documents_owner_scope_check;
ALTER TABLE public.documents
  ADD CONSTRAINT documents_owner_scope_check CHECK ((recipient_id IS NOT NULL) <> (helper_id IS NOT NULL));

DROP POLICY IF EXISTS "Helper owners and admins read helper documents" ON public.documents;
CREATE POLICY "Helper owners and admins read helper documents"
  ON public.documents FOR SELECT TO authenticated
  USING (helper_id = auth.uid() OR (helper_id IS NOT NULL AND public.is_platform_admin()));

CREATE OR REPLACE FUNCTION public.can_manage_helper_document_path(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND public.current_account_type() = 'helper'
    AND split_part(coalesce(p_name, ''), '/', 1) = 'helpers'
    AND split_part(p_name, '/', 2) = auth.uid()::text
    AND split_part(p_name, '/', 3) <> ''
    AND p_name !~ '\.\.';
$$;
REVOKE EXECUTE ON FUNCTION public.can_manage_helper_document_path(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_helper_document_path(text) TO authenticated;

DROP POLICY IF EXISTS "documents_upload_managed_folder" ON storage.objects;
CREATE POLICY "documents_upload_managed_folder" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'documents'
    AND (public.can_manage_recipient_path(name) OR public.can_manage_helper_document_path(name))
  );

DROP POLICY IF EXISTS "documents_read_registered" ON storage.objects;
CREATE POLICY "documents_read_registered" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'documents'
    AND (
      EXISTS (
        SELECT 1 FROM public.documents d
        WHERE d.storage_path = objects.name AND d.status = 'available'
      )
      OR (
        owner_id = auth.uid()::text
        AND (
          public.can_manage_recipient_path(name)
          OR public.can_manage_helper_document_path(name)
        )
        AND NOT EXISTS (SELECT 1 FROM public.documents d WHERE d.storage_path = objects.name)
      )
    )
  );

DROP POLICY IF EXISTS "documents_remove_unregistered" ON storage.objects;
CREATE POLICY "documents_remove_unregistered" ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'documents'
    AND owner_id = auth.uid()::text
    AND (
      public.can_manage_recipient_path(name)
      OR public.can_manage_helper_document_path(name)
    )
    AND NOT EXISTS (SELECT 1 FROM public.documents d WHERE d.storage_path = objects.name)
  );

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
    WHEN 'helper' THEN ARRAY[
      'fullName','phone','professionalStatus','businessName','otherStatusExplanation',
      'serviceCategoryIds','skills','qualifications','servicePostalCode','serviceCity',
      'serviceRadiusKm','availabilityDays','availabilityNotes','hourlyRate','pricingNotes'
    ]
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
      WHEN v_key IN ('fullName','recipientName','providerName','businessName') THEN 120
      WHEN v_key IN ('phone','providerPhone') THEN 40
      WHEN v_key = 'street' THEN 160
      WHEN v_key IN ('postalCode','providerPostalCode','servicePostalCode') THEN 10
      WHEN v_key IN ('city','recipientCity','providerCity','serviceCity') THEN 80
      WHEN v_key = 'providerServiceArea' THEN 300
      WHEN v_key = 'providerEmail' THEN 200
      WHEN v_key IN ('providerDescription','skills','qualifications','availabilityNotes','pricingNotes') THEN 1200
      WHEN v_key = 'otherStatusExplanation' THEN 400
      WHEN v_key = 'serviceCategoryIds' THEN 1000
      WHEN v_key = 'availabilityDays' THEN 64
      WHEN v_key = 'serviceRadiusKm' THEN 3
      WHEN v_key = 'hourlyRate' THEN 8
      WHEN v_key = 'professionalStatus' THEN 32
      ELSE 0
    END;
    IF char_length(v_text) > v_max THEN RAISE EXCEPTION 'Onboarding field is too long'; END IF;
    IF v_key IN ('postalCode','providerPostalCode','servicePostalCode') AND v_text <> '' AND v_text !~ '^[0-9]{5}$' THEN
      RAISE EXCEPTION 'Invalid postal code';
    END IF;
    IF v_key = 'professionalStatus' AND v_text <> ''
       AND v_text NOT IN ('self_employed','sole_trader','freelancer','provider_employee','volunteer','other') THEN
      RAISE EXCEPTION 'Invalid professional status';
    END IF;
    IF v_key = 'serviceCategoryIds' AND v_text <> ''
       AND v_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(,[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})*$' THEN
      RAISE EXCEPTION 'Invalid service categories';
    END IF;
    IF v_key = 'availabilityDays' AND v_text <> '' THEN
      IF v_text !~ '^(mon|tue|wed|thu|fri|sat|sun)(,(mon|tue|wed|thu|fri|sat|sun))*$'
         OR (SELECT count(*) FROM unnest(string_to_array(v_text, ',')) AS days(value))
            <> (SELECT count(DISTINCT value) FROM unnest(string_to_array(v_text, ',')) AS days(value)) THEN
        RAISE EXCEPTION 'Invalid availability days';
      END IF;
    END IF;
    IF v_key = 'serviceRadiusKm' AND v_text <> '' AND (v_text !~ '^[0-9]{1,3}$' OR v_text::integer NOT BETWEEN 1 AND 200) THEN
      RAISE EXCEPTION 'Invalid service radius';
    END IF;
    IF v_key = 'hourlyRate' AND v_text <> '' AND (v_text !~ '^[0-9]{1,3}(\.[0-9]{1,2})?$' OR v_text::numeric NOT BETWEEN 0 AND 500) THEN
      RAISE EXCEPTION 'Invalid hourly rate';
    END IF;
    v_clean := v_clean || jsonb_build_object(v_key, v_text);
  END LOOP;

  RETURN v_clean;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.onboarding_clean_data(jsonb, text) FROM PUBLIC, anon, authenticated;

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
  IF p_step IS NULL
     OR (v_role = 'helper' AND p_step NOT BETWEEN 0 AND 10)
     OR (v_role <> 'helper' AND p_step NOT BETWEEN 0 AND 2) THEN
    RAISE EXCEPTION 'Invalid onboarding step';
  END IF;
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
  v_professional_status text;
  v_category_ids uuid[];
  v_available_days text[];
  v_hourly_rate numeric(7,2);
  v_radius smallint;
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
    v_professional_status := coalesce(v_data->>'professionalStatus', '');
    v_postal_code := coalesce(v_data->>'servicePostalCode', '');
    v_city := btrim(coalesce(v_data->>'serviceCity', ''));
    v_radius := nullif(v_data->>'serviceRadiusKm', '')::smallint;
    v_category_ids := string_to_array(coalesce(v_data->>'serviceCategoryIds', ''), ',')::uuid[];
    v_available_days := string_to_array(coalesce(v_data->>'availabilityDays', ''), ',');
    v_hourly_rate := nullif(v_data->>'hourlyRate', '')::numeric;
    IF v_professional_status NOT IN ('self_employed','sole_trader','freelancer','provider_employee','volunteer','other') THEN
      RAISE EXCEPTION 'Select a professional status';
    END IF;
    IF v_postal_code !~ '^[0-9]{5}$' OR char_length(v_city) < 2 OR v_radius IS NULL OR v_radius NOT BETWEEN 1 AND 200 THEN
      RAISE EXCEPTION 'Complete your service area';
    END IF;
    IF coalesce(array_length(v_category_ids, 1), 0) = 0 OR cardinality(v_category_ids) > 20
       OR EXISTS (
         SELECT 1 FROM unnest(v_category_ids) chosen(id)
         LEFT JOIN public.service_categories c ON c.id = chosen.id
         WHERE c.id IS NULL
       ) THEN
      RAISE EXCEPTION 'Select valid service categories';
    END IF;
    IF coalesce(array_length(v_available_days, 1), 0) = 0 THEN RAISE EXCEPTION 'Select at least one available day'; END IF;
    IF v_professional_status = 'sole_trader' AND char_length(btrim(coalesce(v_data->>'businessName',''))) < 2 THEN
      RAISE EXCEPTION 'Enter your business name';
    END IF;
    IF v_professional_status = 'other' AND char_length(btrim(coalesce(v_data->>'otherStatusExplanation',''))) < 2 THEN
      RAISE EXCEPTION 'Describe your professional status';
    END IF;
    IF v_professional_status = 'volunteer' THEN
      v_hourly_rate := NULL;
    ELSIF v_hourly_rate IS NULL OR v_hourly_rate <= 0 OR v_hourly_rate > 500 THEN
      RAISE EXCEPTION 'Enter a valid hourly price';
    END IF;

    INSERT INTO public.helper_professional_profiles (
      user_id, professional_status, business_name, other_status_explanation,
      service_category_ids, skills, qualifications, service_postal_code, service_city,
      service_radius_km, availability_days, availability_notes, hourly_rate, pricing_notes,
      profile_status, submitted_at, updated_at
    ) VALUES (
      v_uid, v_professional_status,
      left(btrim(coalesce(v_data->>'businessName','')), 120),
      left(btrim(coalesce(v_data->>'otherStatusExplanation','')), 400),
      v_category_ids,
      left(btrim(coalesce(v_data->>'skills','')), 1200),
      left(btrim(coalesce(v_data->>'qualifications','')), 1200),
      v_postal_code, left(v_city, 80), v_radius, v_available_days,
      left(btrim(coalesce(v_data->>'availabilityNotes','')), 1200),
      v_hourly_rate,
      left(btrim(coalesce(v_data->>'pricingNotes','')), 1200),
      'pending', now(), now()
    )
    ON CONFLICT (user_id) DO UPDATE SET
      professional_status = EXCLUDED.professional_status,
      business_name = EXCLUDED.business_name,
      other_status_explanation = EXCLUDED.other_status_explanation,
      service_category_ids = EXCLUDED.service_category_ids,
      skills = EXCLUDED.skills,
      qualifications = EXCLUDED.qualifications,
      service_postal_code = EXCLUDED.service_postal_code,
      service_city = EXCLUDED.service_city,
      service_radius_km = EXCLUDED.service_radius_km,
      availability_days = EXCLUDED.availability_days,
      availability_notes = EXCLUDED.availability_notes,
      hourly_rate = EXCLUDED.hourly_rate,
      pricing_notes = EXCLUDED.pricing_notes,
      profile_status = 'pending',
      reviewed_by = NULL,
      reviewed_at = NULL,
      review_note = '',
      submitted_at = now(),
      updated_at = now();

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
  SET current_step = CASE WHEN v_role = 'helper' THEN 11 ELSE 3 END,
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

CREATE OR REPLACE FUNCTION public.helper_profile_is_complete(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.helper_professional_profiles h
    JOIN public.profiles p ON p.id = h.user_id
    WHERE h.user_id = p_user
      AND char_length(btrim(p.full_name)) >= 2
      AND length(regexp_replace(coalesce(p.phone,''), '[^0-9]', '', 'g')) >= 6
      AND cardinality(h.service_category_ids) > 0
      AND h.service_postal_code ~ '^[0-9]{5}$'
      AND char_length(btrim(h.service_city)) >= 2
      AND h.service_radius_km BETWEEN 1 AND 200
      AND cardinality(h.availability_days) > 0
      AND (h.professional_status <> 'sole_trader' OR char_length(btrim(h.business_name)) >= 2)
      AND (h.professional_status <> 'other' OR char_length(btrim(h.other_status_explanation)) >= 2)
      AND (
        (h.professional_status = 'volunteer' AND h.hourly_rate IS NULL)
        OR (h.professional_status <> 'volunteer' AND h.hourly_rate BETWEEN 0.01 AND 500)
      )
  );
$$;
REVOKE EXECUTE ON FUNCTION public.helper_profile_is_complete(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_my_helper_document_requirements()
RETURNS TABLE (
  requirement_id uuid,
  requirement_key text,
  title text,
  explanation text,
  is_required boolean,
  requires_expiry_date boolean,
  status text,
  document_id uuid,
  storage_path text,
  file_status text,
  malware_scan_status text,
  expires_on date,
  review_note text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_professional_status text;
  v_category_ids uuid[];
BEGIN
  IF v_uid IS NULL OR public.current_account_type() IS DISTINCT FROM 'helper' THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT coalesce(
      (SELECT d.draft_data->>'professionalStatus' FROM public.onboarding_drafts d WHERE d.user_id = v_uid AND d.status = 'in_progress'),
      h.professional_status
    ),
    coalesce(
      (SELECT string_to_array(nullif(d.draft_data->>'serviceCategoryIds',''), ',')::uuid[]
       FROM public.onboarding_drafts d WHERE d.user_id = v_uid AND d.status = 'in_progress'),
      h.service_category_ids
    )
  INTO v_professional_status, v_category_ids
  FROM (SELECT 1) seed
  LEFT JOIN public.helper_professional_profiles h ON h.user_id = v_uid;

  IF v_professional_status IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT r.id, r.requirement_key, r.title, r.explanation, r.is_required, r.requires_expiry_date,
    CASE
      WHEN hd.id IS NULL THEN CASE WHEN r.is_required THEN 'required' ELSE 'missing' END
      WHEN d.status = 'rejected' OR hd.review_status = 'rejected' THEN 'rejected'
      WHEN hd.review_status = 'replacement_required' THEN 'replacement_required'
      WHEN hd.expires_on IS NOT NULL AND hd.expires_on < current_date THEN 'expired'
      WHEN hd.review_status = 'verified' THEN 'verified'
      WHEN hd.review_status = 'under_review' THEN 'under_review'
      ELSE 'uploaded'
    END,
    hd.document_id,
    d.storage_path,
    d.status,
    d.malware_scan_status,
    hd.expires_on,
    hd.review_note
  FROM public.helper_document_requirement_rules r
  LEFT JOIN public.helper_professional_documents hd
    ON hd.helper_id = v_uid AND hd.requirement_rule_id = r.id AND hd.is_current
  LEFT JOIN public.documents d ON d.id = hd.document_id
  WHERE r.active
    AND (r.professional_status IS NULL OR r.professional_status = v_professional_status)
    AND (r.service_category_id IS NULL OR r.service_category_id = ANY(coalesce(v_category_ids, '{}'::uuid[])))
  ORDER BY r.is_required DESC, r.title;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_my_helper_document_requirements() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_helper_document_requirements() TO authenticated;

CREATE OR REPLACE FUNCTION public.register_helper_professional_document(
  p_requirement uuid,
  p_path text,
  p_title text,
  p_expires_on date DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_professional_status text;
  v_category_ids uuid[];
  v_rule public.helper_document_requirement_rules%ROWTYPE;
  v_size bigint;
  v_mime text;
  v_document uuid;
BEGIN
  IF v_uid IS NULL OR public.current_account_type() IS DISTINCT FROM 'helper' THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF coalesce(p_path, '') NOT LIKE 'helpers/' || v_uid::text || '/%' OR p_path LIKE '%..%' THEN RAISE EXCEPTION 'Invalid path'; END IF;
  IF char_length(btrim(coalesce(p_title,''))) NOT BETWEEN 1 AND 160 THEN RAISE EXCEPTION 'Invalid title'; END IF;
  IF p_expires_on IS NOT NULL AND p_expires_on < current_date THEN RAISE EXCEPTION 'Expiry date must be in the future'; END IF;

  SELECT coalesce(
      (SELECT d.draft_data->>'professionalStatus' FROM public.onboarding_drafts d WHERE d.user_id = v_uid AND d.status = 'in_progress'),
      h.professional_status
    ),
    coalesce(
      (SELECT string_to_array(nullif(d.draft_data->>'serviceCategoryIds',''), ',')::uuid[]
       FROM public.onboarding_drafts d WHERE d.user_id = v_uid AND d.status = 'in_progress'),
      h.service_category_ids
    )
  INTO v_professional_status, v_category_ids
  FROM (SELECT 1) seed
  LEFT JOIN public.helper_professional_profiles h ON h.user_id = v_uid;
  IF v_professional_status IS NULL THEN RAISE EXCEPTION 'Complete professional status first'; END IF;

  SELECT * INTO v_rule
  FROM public.helper_document_requirement_rules r
  WHERE r.id = p_requirement AND r.active
    AND (r.professional_status IS NULL OR r.professional_status = v_professional_status)
    AND (r.service_category_id IS NULL OR r.service_category_id = ANY(coalesce(v_category_ids, '{}'::uuid[])));
  IF NOT FOUND THEN RAISE EXCEPTION 'Document requirement is not available'; END IF;
  IF v_rule.requires_expiry_date AND p_expires_on IS NULL THEN RAISE EXCEPTION 'Expiry date is required'; END IF;

  SELECT (o.metadata->>'size')::bigint, o.metadata->>'mimetype'
  INTO v_size, v_mime
  FROM storage.objects o
  WHERE o.bucket_id = 'documents' AND o.name = p_path AND o.owner_id = v_uid::text;
  IF v_mime IS NULL THEN RAISE EXCEPTION 'File not found'; END IF;
  IF v_mime NOT IN ('application/pdf','image/jpeg','image/png') OR coalesce(v_size, 0) > 10485760 THEN
    RAISE EXCEPTION 'Invalid file';
  END IF;

  UPDATE public.helper_professional_documents
  SET is_current = false
  WHERE helper_id = v_uid AND requirement_rule_id = v_rule.id AND is_current;

  INSERT INTO public.documents (recipient_id, helper_id, uploaded_by, category, title, storage_path, mime_type, size_bytes)
  VALUES (NULL, v_uid, v_uid, 'other', left(btrim(p_title), 160), p_path, v_mime, coalesce(v_size, 0))
  RETURNING id INTO v_document;

  INSERT INTO public.helper_professional_documents (helper_id, requirement_rule_id, document_id, expires_on)
  VALUES (v_uid, v_rule.id, v_document, p_expires_on);

  PERFORM public.log_audit(
    'helper.document_uploaded', 'helper_document', v_document, NULL,
    jsonb_build_object('requirement_key', v_rule.requirement_key)
  );
  RETURN v_document;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.register_helper_professional_document(uuid, text, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_helper_professional_document(uuid, text, text, date) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_helper_professional_profile()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_result jsonb;
BEGIN
  IF v_uid IS NULL OR public.current_account_type() IS DISTINCT FROM 'helper' THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT to_jsonb(h) || jsonb_build_object(
    'full_name', p.full_name,
    'profile_complete', public.helper_profile_is_complete(h.user_id),
    'qualification_verified', EXISTS (
      SELECT 1 FROM public.helper_professional_documents hd
      JOIN public.helper_document_requirement_rules r ON r.id = hd.requirement_rule_id
      JOIN public.documents d ON d.id = hd.document_id
      WHERE hd.helper_id = h.user_id AND hd.is_current AND hd.review_status = 'verified'
        AND d.status = 'available' AND r.requirement_key = 'qualification'
        AND (hd.expires_on IS NULL OR hd.expires_on >= current_date)
    ),
    'insurance_reviewed', EXISTS (
      SELECT 1 FROM public.helper_professional_documents hd
      JOIN public.helper_document_requirement_rules r ON r.id = hd.requirement_rule_id
      WHERE hd.helper_id = h.user_id AND hd.is_current AND r.requirement_key = 'liability_insurance'
        AND hd.review_status IN ('verified','rejected','replacement_required')
        AND hd.reviewed_at IS NOT NULL
    ),
    'platform_approved', h.profile_status = 'approved'
  )
  INTO v_result
  FROM public.helper_professional_profiles h
  JOIN public.profiles p ON p.id = h.user_id
  WHERE h.user_id = v_uid;
  RETURN v_result;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_my_helper_professional_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_helper_professional_profile() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_list_helper_profiles()
RETURNS TABLE (
  user_id uuid,
  full_name text,
  professional_status text,
  business_name text,
  other_status_explanation text,
  service_category_names text[],
  skills text,
  qualifications text,
  service_city text,
  service_postal_code text,
  service_radius_km smallint,
  availability_days text[],
  availability_notes text,
  hourly_rate numeric,
  pricing_notes text,
  profile_status text,
  submitted_at timestamptz,
  review_note text,
  profile_complete boolean,
  qualification_verified boolean,
  insurance_reviewed boolean,
  platform_approved boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  RETURN QUERY
  SELECT h.user_id, p.full_name, h.professional_status, h.business_name, h.other_status_explanation,
    coalesce(array_agg(DISTINCT c.name) FILTER (WHERE c.id IS NOT NULL), '{}'::text[]),
    h.skills, h.qualifications, h.service_city, h.service_postal_code, h.service_radius_km,
    h.availability_days, h.availability_notes, h.hourly_rate, h.pricing_notes, h.profile_status,
    h.submitted_at, h.review_note, public.helper_profile_is_complete(h.user_id),
    EXISTS (
      SELECT 1 FROM public.helper_professional_documents hd
      JOIN public.helper_document_requirement_rules r ON r.id = hd.requirement_rule_id
      JOIN public.documents d ON d.id = hd.document_id
      WHERE hd.helper_id = h.user_id AND hd.is_current AND hd.review_status = 'verified'
        AND d.status = 'available' AND r.requirement_key = 'qualification'
        AND (hd.expires_on IS NULL OR hd.expires_on >= current_date)
    ),
    EXISTS (
      SELECT 1 FROM public.helper_professional_documents hd
      JOIN public.helper_document_requirement_rules r ON r.id = hd.requirement_rule_id
      WHERE hd.helper_id = h.user_id AND hd.is_current AND r.requirement_key = 'liability_insurance'
        AND hd.review_status IN ('verified','rejected','replacement_required')
        AND hd.reviewed_at IS NOT NULL
    ),
    h.profile_status = 'approved'
  FROM public.helper_professional_profiles h
  JOIN public.profiles p ON p.id = h.user_id
  LEFT JOIN public.service_categories c ON c.id = ANY(h.service_category_ids)
  GROUP BY h.user_id, p.full_name
  ORDER BY (h.profile_status = 'pending') DESC, h.submitted_at DESC;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_list_helper_profiles() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_helper_profiles() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_list_helper_documents()
RETURNS TABLE (
  helper_id uuid,
  full_name text,
  document_id uuid,
  requirement_key text,
  requirement_title text,
  requirement_explanation text,
  document_title text,
  storage_path text,
  mime_type text,
  document_status text,
  malware_scan_status text,
  review_status text,
  expires_on date,
  uploaded_at timestamptz,
  reviewed_at timestamptz,
  review_note text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  RETURN QUERY
  SELECT hd.helper_id, p.full_name, d.id, r.requirement_key, r.title, r.explanation,
    d.title, d.storage_path, d.mime_type, d.status, d.malware_scan_status,
    CASE WHEN hd.expires_on IS NOT NULL AND hd.expires_on < current_date AND hd.review_status = 'verified'
      THEN 'expired' ELSE hd.review_status END,
    hd.expires_on, hd.uploaded_at, hd.reviewed_at, hd.review_note
  FROM public.helper_professional_documents hd
  JOIN public.profiles p ON p.id = hd.helper_id
  JOIN public.documents d ON d.id = hd.document_id
  JOIN public.helper_document_requirement_rules r ON r.id = hd.requirement_rule_id
  WHERE hd.is_current
  ORDER BY (hd.review_status IN ('uploaded','under_review')) DESC, hd.uploaded_at DESC;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_list_helper_documents() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_helper_documents() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_review_helper_document(
  p_document uuid,
  p_status text,
  p_note text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_doc public.helper_professional_documents%ROWTYPE;
  v_file public.documents%ROWTYPE;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('under_review','verified','rejected','replacement_required') THEN RAISE EXCEPTION 'Invalid review status'; END IF;
  IF char_length(coalesce(p_note,'')) > 1000 THEN RAISE EXCEPTION 'Review note too long'; END IF;
  IF p_status IN ('rejected','replacement_required') AND char_length(btrim(coalesce(p_note,''))) < 3 THEN
    RAISE EXCEPTION 'A review note is required';
  END IF;
  SELECT * INTO v_doc FROM public.helper_professional_documents
  WHERE document_id = p_document AND is_current FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found'; END IF;
  SELECT * INTO v_file FROM public.documents WHERE id = p_document;
  IF p_status IN ('under_review','verified') AND v_file.status <> 'available' THEN
    RAISE EXCEPTION 'Document is not available for review';
  END IF;
  IF p_status = 'verified' AND v_doc.expires_on IS NOT NULL AND v_doc.expires_on < current_date THEN
    RAISE EXCEPTION 'Expired documents cannot be verified';
  END IF;

  UPDATE public.helper_professional_documents
  SET review_status = p_status,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      review_note = left(btrim(coalesce(p_note,'')), 1000)
  WHERE id = v_doc.id;
  PERFORM public.log_audit(
    'helper.document_reviewed', 'helper_document', p_document, NULL,
    jsonb_build_object('from', v_doc.review_status, 'to', p_status)
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_review_helper_document(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_helper_document(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_helper_profile_status(
  p_helper uuid,
  p_status text,
  p_note text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_status text;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('approved','changes_requested','rejected') THEN RAISE EXCEPTION 'Invalid profile status'; END IF;
  IF char_length(coalesce(p_note,'')) > 1000 THEN RAISE EXCEPTION 'Review note too long'; END IF;
  SELECT profile_status INTO v_old_status FROM public.helper_professional_profiles
  WHERE user_id = p_helper FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found'; END IF;
  IF p_status = 'approved' AND NOT public.helper_profile_is_complete(p_helper) THEN
    RAISE EXCEPTION 'Profile is incomplete';
  END IF;
  IF p_status = 'approved' AND EXISTS (
    SELECT 1
    FROM public.helper_document_requirement_rules r
    JOIN public.helper_professional_profiles h ON h.user_id = p_helper
    WHERE r.active AND r.is_required
      AND (r.professional_status IS NULL OR r.professional_status = h.professional_status)
      AND (r.service_category_id IS NULL OR r.service_category_id = ANY(h.service_category_ids))
      AND NOT EXISTS (
        SELECT 1 FROM public.helper_professional_documents hd
        JOIN public.documents d ON d.id = hd.document_id
        WHERE hd.helper_id = p_helper AND hd.requirement_rule_id = r.id AND hd.is_current
          AND hd.review_status = 'verified' AND d.status = 'available'
          AND (hd.expires_on IS NULL OR hd.expires_on >= current_date)
      )
  ) THEN
    RAISE EXCEPTION 'Required documents are not verified';
  END IF;
  UPDATE public.helper_professional_profiles
  SET profile_status = p_status, reviewed_by = auth.uid(), reviewed_at = now(),
      review_note = left(btrim(coalesce(p_note,'')), 1000), updated_at = now()
  WHERE user_id = p_helper;
  PERFORM public.log_audit(
    'helper.profile_reviewed', 'helper_profile', p_helper, NULL,
    jsonb_build_object('from', v_old_status, 'to', p_status)
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_set_helper_profile_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_helper_profile_status(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_public_helper_profiles()
RETURNS TABLE (
  display_name text,
  professional_status text,
  service_city text,
  service_radius_km smallint,
  service_categories text[],
  available_days text[],
  hourly_rate numeric,
  profile_complete boolean,
  qualification_verified boolean,
  insurance_reviewed boolean,
  platform_approved boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.full_name, h.professional_status, h.service_city, h.service_radius_km,
    coalesce(array_agg(DISTINCT c.name) FILTER (WHERE c.id IS NOT NULL), '{}'::text[]),
    h.availability_days, h.hourly_rate, public.helper_profile_is_complete(h.user_id),
    EXISTS (
      SELECT 1 FROM public.helper_professional_documents hd
      JOIN public.helper_document_requirement_rules r ON r.id = hd.requirement_rule_id
      JOIN public.documents d ON d.id = hd.document_id
      WHERE hd.helper_id = h.user_id AND hd.is_current AND hd.review_status = 'verified'
        AND d.status = 'available' AND r.requirement_key = 'qualification'
        AND (hd.expires_on IS NULL OR hd.expires_on >= current_date)
    ),
    EXISTS (
      SELECT 1 FROM public.helper_professional_documents hd
      JOIN public.helper_document_requirement_rules r ON r.id = hd.requirement_rule_id
      WHERE hd.helper_id = h.user_id AND hd.is_current AND r.requirement_key = 'liability_insurance'
        AND hd.review_status IN ('verified','rejected','replacement_required')
        AND hd.reviewed_at IS NOT NULL
    ),
    h.profile_status = 'approved'
  FROM public.helper_professional_profiles h
  JOIN public.profiles p ON p.id = h.user_id
  LEFT JOIN public.service_categories c ON c.id = ANY(h.service_category_ids)
  WHERE h.profile_status = 'approved' AND public.helper_profile_is_complete(h.user_id)
  GROUP BY h.user_id, p.full_name
  ORDER BY h.service_city, p.full_name;
$$;
REVOKE EXECUTE ON FUNCTION public.get_public_helper_profiles() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_helper_profiles() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.restart_my_helper_professional_onboarding()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_draft public.onboarding_drafts%ROWTYPE;
  v_profile public.helper_professional_profiles%ROWTYPE;
  v_profile_found boolean := false;
  v_profile_data jsonb := '{}'::jsonb;
  v_full_name text;
  v_phone text;
BEGIN
  IF v_uid IS NULL OR public.current_account_type() IS DISTINCT FROM 'helper' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF coalesce((public.my_admin_status()->>'is_admin')::boolean, false) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  SELECT * INTO v_profile
  FROM public.helper_professional_profiles
  WHERE user_id = v_uid
  FOR UPDATE;
  v_profile_found := FOUND;
  IF v_profile_found THEN
    IF v_profile.profile_status NOT IN ('changes_requested','rejected') THEN
      RAISE EXCEPTION 'Professional profile cannot be edited in its current status';
    END IF;
    SELECT full_name, phone INTO v_full_name, v_phone
    FROM public.profiles WHERE id = v_uid;
    v_profile_data := jsonb_build_object(
      'fullName', coalesce(v_full_name, ''),
      'phone', coalesce(v_phone, ''),
      'professionalStatus', v_profile.professional_status,
      'businessName', v_profile.business_name,
      'otherStatusExplanation', v_profile.other_status_explanation,
      'serviceCategoryIds', coalesce(array_to_string(v_profile.service_category_ids, ','), ''),
      'skills', v_profile.skills,
      'qualifications', v_profile.qualifications,
      'servicePostalCode', v_profile.service_postal_code,
      'serviceCity', v_profile.service_city,
      'serviceRadiusKm', v_profile.service_radius_km::text,
      'availabilityDays', coalesce(array_to_string(v_profile.availability_days, ','), ''),
      'availabilityNotes', v_profile.availability_notes,
      'hourlyRate', coalesce(v_profile.hourly_rate::text, ''),
      'pricingNotes', v_profile.pricing_notes
    );
  END IF;

  SELECT * INTO v_draft
  FROM public.onboarding_drafts
  WHERE user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.onboarding_drafts (user_id, current_step, draft_data, status)
    VALUES (v_uid, 0, v_profile_data, 'in_progress')
    RETURNING * INTO v_draft;
  ELSIF v_draft.status = 'completed' OR v_profile_found THEN
    UPDATE public.onboarding_drafts
    SET current_step = 0, draft_data = v_profile_data, status = 'in_progress',
        updated_at = now(), completed_at = NULL
    WHERE user_id = v_uid
    RETURNING * INTO v_draft;
    PERFORM public.log_audit(
      'helper.professional_onboarding_reopened', 'onboarding', v_uid, NULL,
      jsonb_build_object('role', 'helper', 'previous_profile_status', v_profile.profile_status)
    );
  END IF;

  RETURN jsonb_build_object(
    'status', v_draft.status,
    'current_step', v_draft.current_step,
    'data', v_draft.draft_data,
    'updated_at', v_draft.updated_at
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.restart_my_helper_professional_onboarding() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.restart_my_helper_professional_onboarding() TO authenticated;
