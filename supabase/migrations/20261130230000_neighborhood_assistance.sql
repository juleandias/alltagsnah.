/*
  Private volunteer neighborhood-assistance records, kept separate from
  commercial bookings, service records, and invoices.

  NRW rule notes are based on:
  - AnFöVO NRW § 11, current version valid from 2026-02-19:
    https://recht.nrw.de/lrgv/rechtsverordnung/19022026-anerkennungs-und-foerderungsverordnung-anfoevo
  - NRW MAGS Nachbarschaftshilfe guidance:
    https://www.mags.nrw/startseite/pflege-und-alter/alter-und-pflege/leben-mit-pflegebeduerftigkeit/unterstuetzung-fuer-0
  - NRW MAGS sample declaration:
    https://www.mags.nrw/system/files/media/document/file/mustererklarung-zur-nachbarschaftshilfe.pdf
  - TK guidance on insurer review and receipt fields:
    https://www.tk.de/techniker/pflegeversicherung/ueberblick-pflegeleistungen-pflegegrade/zu-hause-gepflegt/angebote-unterstuetzung-alltag-entlastung-pflege/nachbarschaftshilfe-uebersicht-bundeslaender-2157582

  The platform stores declarations and evidence, but does not certify eligibility
  or promise that any insurer will reimburse an expense. NRW rules are not used
  for other federal states.
*/

CREATE TABLE IF NOT EXISTS public.neighborhood_assistance_rules (
  state_code text PRIMARY KEY CHECK (state_code IN (
    'DE-BW','DE-BY','DE-BE','DE-BB','DE-HB','DE-HH','DE-HE','DE-MV',
    'DE-NI','DE-NW','DE-RP','DE-SL','DE-SN','DE-ST','DE-SH','DE-TH'
  )),
  state_name text NOT NULL,
  configuration_status text NOT NULL DEFAULT 'not_configured'
    CHECK (configuration_status IN ('configured','not_configured')),
  source_url text,
  effective_from date,
  source_checked_at date,
  rule_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    configuration_status = 'not_configured'
    OR (source_url IS NOT NULL AND effective_from IS NOT NULL AND source_checked_at IS NOT NULL)
  )
);

INSERT INTO public.neighborhood_assistance_rules
  (state_code, state_name, configuration_status, source_url, effective_from, source_checked_at, rule_payload)
VALUES
  ('DE-BW','Baden-Württemberg','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-BY','Bayern','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-BE','Berlin','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-BB','Brandenburg','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-HB','Bremen','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-HH','Hamburg','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-HE','Hessen','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-MV','Mecklenburg-Vorpommern','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-NI','Niedersachsen','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-NW','Nordrhein-Westfalen','configured',
    'https://www.mags.nrw/startseite/pflege-und-alter/alter-und-pflege/leben-mit-pflegebeduerftigkeit/unterstuetzung-fuer-0',
    '2024-01-01','2026-11-30',
    '{
      "volunteer_declaration_required": true,
      "exclude_relationship_within_second_degree": true,
      "exclude_shared_household": true,
      "exclude_registered_caregiver": true,
      "training_paths": ["course", "information_material_confirmation"],
      "insurer_data_match_consent_required": true,
      "supported_person_count_is_self_declared": true,
      "supported_person_count_limit": null,
      "monthly_entitlement_eur": 131,
      "legal_source": "https://recht.nrw.de/lrgv/rechtsverordnung/19022026-anerkennungs-und-foerderungsverordnung-anfoevo"
    }'::jsonb),
  ('DE-RP','Rheinland-Pfalz','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-SL','Saarland','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-SN','Sachsen','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-ST','Sachsen-Anhalt','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-SH','Schleswig-Holstein','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-TH','Thüringen','not_configured',NULL,NULL,NULL,'{}'::jsonb)
ON CONFLICT (state_code) DO NOTHING;

ALTER TABLE public.neighborhood_assistance_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.neighborhood_assistance_rules FROM anon, authenticated;
GRANT SELECT ON public.neighborhood_assistance_rules TO authenticated;
DROP POLICY IF EXISTS "Neighborhood assistance rules are readable" ON public.neighborhood_assistance_rules;
CREATE POLICY "Neighborhood assistance rules are readable"
  ON public.neighborhood_assistance_rules FOR SELECT TO authenticated
  USING (true);

CREATE TABLE IF NOT EXISTS public.neighborhood_volunteer_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  volunteer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES public.care_recipients(id) ON DELETE CASCADE,
  state_code text NOT NULL REFERENCES public.neighborhood_assistance_rules(state_code),
  volunteer_declared boolean NOT NULL,
  related_within_second_degree boolean NOT NULL,
  same_household boolean NOT NULL,
  is_registered_caregiver boolean NOT NULL,
  training_path text NOT NULL CHECK (training_path IN ('course','info')),
  training_confirmed boolean NOT NULL DEFAULT false,
  insurer_data_match_consent boolean NOT NULL DEFAULT false,
  supported_person_count smallint NOT NULL CHECK (supported_person_count BETWEEN 1 AND 99),
  review_status text NOT NULL DEFAULT 'pending'
    CHECK (review_status IN ('pending','reviewed','needs_changes')),
  review_note text,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (volunteer_id, recipient_id)
);
CREATE INDEX IF NOT EXISTS neighborhood_applications_recipient_idx
  ON public.neighborhood_volunteer_applications(recipient_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS neighborhood_applications_volunteer_idx
  ON public.neighborhood_volunteer_applications(volunteer_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.neighborhood_assistance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.neighborhood_volunteer_applications(id) ON DELETE CASCADE,
  activity_date date NOT NULL,
  activity_type text NOT NULL CHECK (activity_type IN ('companionship','shopping','walk','household','other')),
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 1 AND 1440),
  expense_amount numeric(8,2) NOT NULL DEFAULT 0 CHECK (expense_amount BETWEEN 0 AND 1000),
  expense_note text CHECK (expense_note IS NULL OR char_length(expense_note) <= 300),
  insurer_confirmation_status text NOT NULL DEFAULT 'pending'
    CHECK (insurer_confirmation_status IN ('pending','confirmed','declined')),
  insurer_note text CHECK (insurer_note IS NULL OR char_length(insurer_note) <= 500),
  insurer_reported_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  insurer_reported_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS neighborhood_records_application_date_idx
  ON public.neighborhood_assistance_records(application_id, activity_date DESC);

CREATE TABLE IF NOT EXISTS public.neighborhood_assistance_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.neighborhood_volunteer_applications(id) ON DELETE CASCADE,
  record_id uuid REFERENCES public.neighborhood_assistance_records(id) ON DELETE CASCADE,
  uploaded_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  document_type text NOT NULL CHECK (document_type IN ('training','expense','other')),
  storage_path text NOT NULL UNIQUE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf','image/jpeg','image/png')),
  size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  status text NOT NULL DEFAULT 'quarantined'
    CHECK (status IN ('quarantined','available','rejected')),
  content_verified_at timestamptz,
  malware_scan_status text NOT NULL DEFAULT 'pending'
    CHECK (malware_scan_status IN ('pending','clean','infected','failed','not_configured')),
  malware_scanned_at timestamptz,
  rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (document_type <> 'training' OR record_id IS NULL)
);
CREATE INDEX IF NOT EXISTS neighborhood_documents_application_idx
  ON public.neighborhood_assistance_documents(application_id, created_at DESC);
CREATE INDEX IF NOT EXISTS neighborhood_documents_record_idx
  ON public.neighborhood_assistance_documents(record_id, created_at DESC)
  WHERE record_id IS NOT NULL;

ALTER TABLE public.neighborhood_volunteer_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.neighborhood_assistance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.neighborhood_assistance_documents ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.neighborhood_volunteer_applications FROM anon, authenticated;
REVOKE ALL ON public.neighborhood_assistance_records FROM anon, authenticated;
REVOKE ALL ON public.neighborhood_assistance_documents FROM anon, authenticated;
GRANT SELECT ON public.neighborhood_volunteer_applications TO authenticated;
GRANT SELECT ON public.neighborhood_assistance_records TO authenticated;
GRANT SELECT ON public.neighborhood_assistance_documents TO authenticated;

CREATE OR REPLACE FUNCTION public.is_neighborhood_application_party(p_application uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.neighborhood_volunteer_applications a
    WHERE a.id = p_application
      AND (
        a.volunteer_id = auth.uid()
        OR public.can_access_recipient(a.recipient_id)
        OR public.is_platform_admin()
      )
  );
$$;
REVOKE EXECUTE ON FUNCTION public.is_neighborhood_application_party(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_neighborhood_application_party(uuid) TO authenticated;

DROP POLICY IF EXISTS "Volunteer and recipient parties read neighborhood applications" ON public.neighborhood_volunteer_applications;
CREATE POLICY "Volunteer and recipient parties read neighborhood applications"
  ON public.neighborhood_volunteer_applications FOR SELECT TO authenticated
  USING (volunteer_id = auth.uid() OR public.can_access_recipient(recipient_id) OR public.is_platform_admin());

DROP POLICY IF EXISTS "Parties read neighborhood assistance records" ON public.neighborhood_assistance_records;
CREATE POLICY "Parties read neighborhood assistance records"
  ON public.neighborhood_assistance_records FOR SELECT TO authenticated
  USING (public.is_neighborhood_application_party(application_id));

CREATE OR REPLACE FUNCTION public.is_neighborhood_document_party(p_document uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.neighborhood_assistance_documents d
    JOIN public.neighborhood_volunteer_applications a ON a.id = d.application_id
    WHERE d.id = p_document
      AND (
        d.uploaded_by = auth.uid()
        OR public.is_platform_admin()
        OR (d.record_id IS NOT NULL AND public.can_access_recipient(a.recipient_id))
      )
  );
$$;
REVOKE EXECUTE ON FUNCTION public.is_neighborhood_document_party(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_neighborhood_document_party(uuid) TO authenticated;

DROP POLICY IF EXISTS "Parties read neighborhood assistance documents" ON public.neighborhood_assistance_documents;
CREATE POLICY "Parties read neighborhood assistance documents"
  ON public.neighborhood_assistance_documents FOR SELECT TO authenticated
  USING (public.is_neighborhood_document_party(id));

DROP TRIGGER IF EXISTS neighborhood_applications_touch ON public.neighborhood_volunteer_applications;
CREATE TRIGGER neighborhood_applications_touch
  BEFORE UPDATE ON public.neighborhood_volunteer_applications
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE OR REPLACE FUNCTION public.save_neighborhood_volunteer_application(
  p_id uuid,
  p_recipient uuid,
  p_state_code text,
  p_volunteer_declared boolean,
  p_related_within_second_degree boolean,
  p_same_household boolean,
  p_is_registered_caregiver boolean,
  p_training_path text,
  p_training_confirmed boolean,
  p_insurer_data_match_consent boolean,
  p_supported_person_count integer
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
  v_existing public.neighborhood_volunteer_applications%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_recipient IS NULL OR NOT public.can_manage_recipient(p_recipient) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.neighborhood_assistance_rules WHERE state_code = p_state_code) THEN
    RAISE EXCEPTION 'Invalid state';
  END IF;
  IF p_training_path NOT IN ('course','info') THEN RAISE EXCEPTION 'Invalid training path'; END IF;
  IF p_supported_person_count IS NULL OR p_supported_person_count NOT BETWEEN 1 AND 99 THEN
    RAISE EXCEPTION 'Invalid supported-person count';
  END IF;
  IF p_volunteer_declared IS NULL OR p_related_within_second_degree IS NULL OR p_same_household IS NULL
     OR p_is_registered_caregiver IS NULL OR p_training_confirmed IS NULL
     OR p_insurer_data_match_consent IS NULL THEN
    RAISE EXCEPTION 'All declaration fields are required';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.neighborhood_volunteer_applications (
      volunteer_id, recipient_id, state_code, volunteer_declared,
      related_within_second_degree, same_household, is_registered_caregiver,
      training_path, training_confirmed, insurer_data_match_consent, supported_person_count
    ) VALUES (
      auth.uid(), p_recipient, p_state_code, p_volunteer_declared,
      p_related_within_second_degree, p_same_household, p_is_registered_caregiver,
      p_training_path, p_training_confirmed, p_insurer_data_match_consent, p_supported_person_count
    )
    ON CONFLICT (volunteer_id, recipient_id) DO UPDATE SET
      state_code = EXCLUDED.state_code,
      volunteer_declared = EXCLUDED.volunteer_declared,
      related_within_second_degree = EXCLUDED.related_within_second_degree,
      same_household = EXCLUDED.same_household,
      is_registered_caregiver = EXCLUDED.is_registered_caregiver,
      training_path = EXCLUDED.training_path,
      training_confirmed = EXCLUDED.training_confirmed,
      insurer_data_match_consent = EXCLUDED.insurer_data_match_consent,
      supported_person_count = EXCLUDED.supported_person_count,
      review_status = 'pending',
      review_note = NULL,
      reviewed_by = NULL,
      reviewed_at = NULL
    WHERE NOT EXISTS (
      SELECT 1 FROM public.neighborhood_assistance_records r
      WHERE r.application_id = neighborhood_volunteer_applications.id
    )
    OR ROW(
      neighborhood_volunteer_applications.state_code,
      neighborhood_volunteer_applications.volunteer_declared,
      neighborhood_volunteer_applications.related_within_second_degree,
      neighborhood_volunteer_applications.same_household,
      neighborhood_volunteer_applications.is_registered_caregiver,
      neighborhood_volunteer_applications.training_path,
      neighborhood_volunteer_applications.training_confirmed,
      neighborhood_volunteer_applications.insurer_data_match_consent,
      neighborhood_volunteer_applications.supported_person_count
    ) IS NOT DISTINCT FROM ROW(
      EXCLUDED.state_code, EXCLUDED.volunteer_declared, EXCLUDED.related_within_second_degree,
      EXCLUDED.same_household, EXCLUDED.is_registered_caregiver, EXCLUDED.training_path,
      EXCLUDED.training_confirmed, EXCLUDED.insurer_data_match_consent, EXCLUDED.supported_person_count
    )
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Declarations cannot change after help is recorded'; END IF;
  ELSE
    SELECT * INTO v_existing
      FROM public.neighborhood_volunteer_applications
      WHERE id = p_id AND volunteer_id = auth.uid()
      FOR UPDATE;
    IF v_existing.id IS NULL OR v_existing.recipient_id <> p_recipient THEN RAISE EXCEPTION 'Not authorized'; END IF;
    IF EXISTS (SELECT 1 FROM public.neighborhood_assistance_records r WHERE r.application_id = p_id)
       AND ROW(
         v_existing.state_code, v_existing.volunteer_declared, v_existing.related_within_second_degree,
         v_existing.same_household, v_existing.is_registered_caregiver, v_existing.training_path,
         v_existing.training_confirmed, v_existing.insurer_data_match_consent, v_existing.supported_person_count
       ) IS DISTINCT FROM ROW(
         p_state_code, p_volunteer_declared, p_related_within_second_degree, p_same_household,
         p_is_registered_caregiver, p_training_path, p_training_confirmed,
         p_insurer_data_match_consent, p_supported_person_count
       ) THEN
      RAISE EXCEPTION 'Declarations cannot change after help is recorded';
    END IF;
    UPDATE public.neighborhood_volunteer_applications SET
      state_code = p_state_code,
      volunteer_declared = p_volunteer_declared,
      related_within_second_degree = p_related_within_second_degree,
      same_household = p_same_household,
      is_registered_caregiver = p_is_registered_caregiver,
      training_path = p_training_path,
      training_confirmed = p_training_confirmed,
      insurer_data_match_consent = p_insurer_data_match_consent,
      supported_person_count = p_supported_person_count,
      review_status = 'pending',
      review_note = NULL,
      reviewed_by = NULL,
      reviewed_at = NULL
    WHERE id = p_id
    RETURNING id INTO v_id;
  END IF;

  PERFORM public.log_audit('neighborhood.application_saved', 'neighborhood_application', v_id, NULL,
    jsonb_build_object('state_code', p_state_code));
  RETURN v_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.save_neighborhood_volunteer_application(uuid,uuid,text,boolean,boolean,boolean,boolean,text,boolean,boolean,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_neighborhood_volunteer_application(uuid,uuid,text,boolean,boolean,boolean,boolean,text,boolean,boolean,integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_neighborhood_assistance(
  p_application uuid,
  p_activity_date date,
  p_activity_type text,
  p_duration_minutes integer,
  p_expense_amount numeric,
  p_expense_note text
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.neighborhood_volunteer_applications a
    WHERE a.id = p_application AND a.volunteer_id = auth.uid()
      AND public.can_manage_recipient(a.recipient_id)
  ) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_activity_date IS NULL OR p_activity_date > current_date THEN RAISE EXCEPTION 'Invalid activity date'; END IF;
  IF p_activity_type NOT IN ('companionship','shopping','walk','household','other') THEN RAISE EXCEPTION 'Invalid activity type'; END IF;
  IF p_duration_minutes IS NULL OR p_duration_minutes NOT BETWEEN 1 AND 1440 THEN RAISE EXCEPTION 'Invalid duration'; END IF;
  IF p_expense_amount IS NULL OR p_expense_amount NOT BETWEEN 0 AND 1000 THEN RAISE EXCEPTION 'Invalid expense amount'; END IF;
  IF char_length(coalesce(p_expense_note, '')) > 300 THEN RAISE EXCEPTION 'Expense note too long'; END IF;

  INSERT INTO public.neighborhood_assistance_records
    (application_id, activity_date, activity_type, duration_minutes, expense_amount, expense_note)
  VALUES
    (p_application, p_activity_date, p_activity_type, p_duration_minutes,
     round(p_expense_amount, 2), nullif(trim(p_expense_note), ''))
  RETURNING id INTO v_id;

  PERFORM public.log_audit('neighborhood.assistance_recorded', 'neighborhood_assistance', v_id, NULL,
    jsonb_build_object('activity_date', p_activity_date, 'expense_amount', round(p_expense_amount, 2)));
  RETURN v_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.record_neighborhood_assistance(uuid,date,text,integer,numeric,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_neighborhood_assistance(uuid,date,text,integer,numeric,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.report_neighborhood_insurer_status(
  p_record uuid,
  p_status text,
  p_note text
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_volunteer uuid;
  v_recipient uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_status NOT IN ('pending','confirmed','declined') THEN RAISE EXCEPTION 'Invalid insurer status'; END IF;
  IF char_length(coalesce(p_note,'')) > 500 THEN RAISE EXCEPTION 'Insurer note too long'; END IF;
  SELECT a.volunteer_id, a.recipient_id INTO v_volunteer, v_recipient
  FROM public.neighborhood_assistance_records r
  JOIN public.neighborhood_volunteer_applications a ON a.id = r.application_id
  WHERE r.id = p_record;
  IF v_volunteer IS NULL THEN RAISE EXCEPTION 'Not found'; END IF;
  IF auth.uid() <> v_volunteer AND NOT public.can_manage_recipient(v_recipient) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  UPDATE public.neighborhood_assistance_records SET
    insurer_confirmation_status = p_status,
    insurer_note = nullif(trim(p_note),''),
    insurer_reported_by = auth.uid(),
    insurer_reported_at = now()
  WHERE id = p_record;
  PERFORM public.log_audit('neighborhood.insurer_status_reported', 'neighborhood_assistance',
    p_record, NULL, jsonb_build_object('status',p_status));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.report_neighborhood_insurer_status(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_neighborhood_insurer_status(uuid,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.register_neighborhood_document(
  p_application uuid,
  p_record uuid,
  p_path text,
  p_title text,
  p_document_type text
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
  v_size bigint;
  v_mime text;
  v_parent uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.neighborhood_volunteer_applications a
    WHERE a.id = p_application AND a.volunteer_id = auth.uid()
      AND public.can_manage_recipient(a.recipient_id)
  ) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_record IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.neighborhood_assistance_records r
    WHERE r.id = p_record AND r.application_id = p_application
  ) THEN RAISE EXCEPTION 'Invalid assistance record'; END IF;
  IF p_document_type NOT IN ('training','expense','other')
     OR (p_document_type = 'training' AND p_record IS NOT NULL)
     OR (p_document_type <> 'training' AND p_record IS NULL) THEN
    RAISE EXCEPTION 'Invalid document type';
  END IF;
  v_parent := coalesce(p_record, p_application);
  IF coalesce(p_path, '') NOT LIKE auth.uid()::text || '/' || v_parent::text || '/%'
     OR p_path LIKE '%..%' THEN RAISE EXCEPTION 'Invalid path'; END IF;
  IF length(trim(coalesce(p_title, ''))) = 0 THEN RAISE EXCEPTION 'Invalid title'; END IF;

  SELECT (o.metadata->>'size')::bigint, o.metadata->>'mimetype'
    INTO v_size, v_mime
  FROM storage.objects o
  WHERE o.bucket_id = 'neighborhood-assistance'
    AND o.name = p_path
    AND o.owner_id = auth.uid()::text;
  IF v_mime IS NULL THEN RAISE EXCEPTION 'File not found'; END IF;
  IF v_mime NOT IN ('application/pdf','image/jpeg','image/png')
     OR coalesce(v_size,0) < 1 OR v_size > 10485760 THEN
    RAISE EXCEPTION 'Invalid file';
  END IF;

  INSERT INTO public.neighborhood_assistance_documents
    (application_id, record_id, uploaded_by, document_type, storage_path, title, mime_type, size_bytes)
  VALUES
    (p_application, p_record, auth.uid(), p_document_type, p_path,
     left(trim(p_title),160), v_mime, v_size)
  RETURNING id INTO v_id;
  PERFORM public.log_audit('neighborhood.document_uploaded', 'neighborhood_document', v_id, NULL,
    jsonb_build_object('document_type', p_document_type, 'application_id', p_application));
  RETURN v_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.register_neighborhood_document(uuid,uuid,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_neighborhood_document(uuid,uuid,text,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.can_upload_neighborhood_assistance_path(p_name text)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user text := split_part(coalesce(p_name,''), '/', 1);
  v_parent text := split_part(coalesce(p_name,''), '/', 2);
  v_parent_id uuid;
BEGIN
  IF auth.uid() IS NULL OR v_user <> auth.uid()::text OR v_parent = '' THEN RETURN false; END IF;
  BEGIN
    v_parent_id := v_parent::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN false;
  END;
  RETURN EXISTS (
    SELECT 1 FROM public.neighborhood_volunteer_applications a
    WHERE a.id = v_parent_id AND a.volunteer_id = auth.uid()
      AND public.can_manage_recipient(a.recipient_id)
  ) OR EXISTS (
    SELECT 1 FROM public.neighborhood_assistance_records r
    JOIN public.neighborhood_volunteer_applications a ON a.id = r.application_id
    WHERE r.id = v_parent_id AND a.volunteer_id = auth.uid()
      AND public.can_manage_recipient(a.recipient_id)
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.can_upload_neighborhood_assistance_path(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_upload_neighborhood_assistance_path(text) TO authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('neighborhood-assistance','neighborhood-assistance',false,10485760,
        ARRAY['application/pdf','image/jpeg','image/png'])
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY['application/pdf','image/jpeg','image/png'];

DROP POLICY IF EXISTS "neighborhood_assistance_upload_own" ON storage.objects;
CREATE POLICY "neighborhood_assistance_upload_own"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'neighborhood-assistance'
    AND public.can_upload_neighborhood_assistance_path(name)
  );

DROP POLICY IF EXISTS "neighborhood_assistance_read_registered" ON storage.objects;
CREATE POLICY "neighborhood_assistance_read_registered"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'neighborhood-assistance'
    AND EXISTS (
      SELECT 1 FROM public.neighborhood_assistance_documents d
      WHERE d.storage_path = storage.objects.name
        AND d.status = 'available'
        AND public.is_neighborhood_document_party(d.id)
    )
  );

DROP POLICY IF EXISTS "neighborhood_assistance_delete_unregistered" ON storage.objects;
CREATE POLICY "neighborhood_assistance_delete_unregistered"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'neighborhood-assistance'
    AND owner_id = auth.uid()::text
    AND public.can_upload_neighborhood_assistance_path(name)
    AND NOT EXISTS (
      SELECT 1 FROM public.neighborhood_assistance_documents d
      WHERE d.storage_path = storage.objects.name
    )
  );

CREATE OR REPLACE FUNCTION public.neighborhood_document_set_verification(
  p_id uuid,
  p_status text,
  p_reason text,
  p_scan text
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d public.neighborhood_assistance_documents%ROWTYPE;
BEGIN
  IF p_status NOT IN ('available','rejected','quarantined') THEN RAISE EXCEPTION 'Invalid status'; END IF;
  IF p_scan NOT IN ('pending','clean','infected','failed','not_configured') THEN RAISE EXCEPTION 'Invalid scan status'; END IF;
  SELECT * INTO d FROM public.neighborhood_assistance_documents WHERE id = p_id FOR UPDATE;
  IF d.id IS NULL THEN RAISE EXCEPTION 'Not found'; END IF;
  IF d.status <> 'quarantined' THEN RETURN d.status; END IF;

  UPDATE public.neighborhood_assistance_documents SET
    status = p_status,
    content_verified_at = CASE WHEN p_status = 'available' OR (p_status = 'quarantined' AND p_reason IS NULL) THEN now() ELSE content_verified_at END,
    malware_scan_status = p_scan,
    malware_scanned_at = CASE WHEN p_scan IN ('clean','infected') THEN now() ELSE malware_scanned_at END,
    rejection_reason = CASE WHEN p_status = 'rejected' THEN left(coalesce(p_reason,'rejected'),60) ELSE NULL END
  WHERE id = p_id;
  PERFORM public.log_audit('neighborhood.document_verification', 'neighborhood_document', p_id, NULL,
    jsonb_build_object('status',p_status,'scan',p_scan,'reason',p_reason));
  RETURN p_status;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.neighborhood_document_set_verification(uuid,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.neighborhood_document_set_verification(uuid,text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_review_neighborhood_application(
  p_application uuid,
  p_status text,
  p_note text
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_old_status text;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_status NOT IN ('reviewed','needs_changes') THEN RAISE EXCEPTION 'Invalid review status'; END IF;
  IF char_length(coalesce(p_note,'')) > 1000 THEN RAISE EXCEPTION 'Review note too long'; END IF;
  SELECT review_status INTO v_old_status
    FROM public.neighborhood_volunteer_applications
    WHERE id = p_application FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found'; END IF;

  UPDATE public.neighborhood_volunteer_applications SET
    review_status = p_status,
    review_note = nullif(trim(p_note),''),
    reviewed_by = auth.uid(),
    reviewed_at = now()
  WHERE id = p_application;
  PERFORM public.log_audit('neighborhood.application_reviewed', 'neighborhood_application',
    p_application, NULL, jsonb_build_object('from',v_old_status,'to',p_status));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_review_neighborhood_application(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_neighborhood_application(uuid,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_save_neighborhood_rule(
  p_state_code text,
  p_configuration_status text,
  p_source_url text,
  p_effective_from date,
  p_rule_payload jsonb
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_configuration_status NOT IN ('configured','not_configured') THEN RAISE EXCEPTION 'Invalid configuration status'; END IF;
  IF p_configuration_status = 'configured' AND (
    coalesce(p_source_url,'') !~ '^https://'
    OR p_effective_from IS NULL
    OR p_rule_payload IS NULL
    OR jsonb_typeof(p_rule_payload) <> 'object'
  ) THEN RAISE EXCEPTION 'Configured rules require an HTTPS source, effective date, and object payload'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.neighborhood_assistance_rules WHERE state_code = p_state_code) THEN
    RAISE EXCEPTION 'Invalid state';
  END IF;

  UPDATE public.neighborhood_assistance_rules SET
    configuration_status = p_configuration_status,
    source_url = CASE WHEN p_configuration_status = 'configured' THEN p_source_url ELSE NULL END,
    effective_from = CASE WHEN p_configuration_status = 'configured' THEN p_effective_from ELSE NULL END,
    source_checked_at = current_date,
    rule_payload = CASE WHEN p_configuration_status = 'configured' THEN p_rule_payload ELSE '{}'::jsonb END,
    updated_at = now()
  WHERE state_code = p_state_code;
  PERFORM public.log_audit('neighborhood.rules_updated', 'neighborhood_assistance_rules', NULL,
    NULL, jsonb_build_object('state_code',p_state_code,'configuration_status',p_configuration_status));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_save_neighborhood_rule(text,text,text,date,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_neighborhood_rule(text,text,text,date,jsonb) TO authenticated;
