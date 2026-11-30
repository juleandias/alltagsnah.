-- Future-care interest intake. The form and database path remain disabled until
-- provider partnerships and a staffed operating process are in place.

INSERT INTO public.feature_flags (key, enabled, maturity, label, description)
VALUES (
  'future_care_interest',
  false,
  'planned',
  'Interesse an künftigen Pflegeleistungen',
  'Standardmäßig gesperrt. Erst nach bestätigten Partnerschaften, Datenschutzprüfung und einem dokumentierten Bearbeitungsprozess freigeben.'
)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.future_care_interest_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  postal_code text NOT NULL CHECK (postal_code ~ '^[0-9]{5}$'),
  service_category text NOT NULL CHECK (
    service_category IN (
      'ambulante_pflege',
      'tagespflege',
      'kurzzeitpflege',
      'vollstationaere_pflege',
      'betreutes_wohnen'
    )
  ),
  desired_start_date date,
  contact_preference text NOT NULL CHECK (contact_preference IN ('email', 'phone')),
  contact_email text,
  contact_phone text,
  care_level smallint CHECK (care_level IS NULL OR care_level BETWEEN 1 AND 5),
  callback_requested boolean NOT NULL DEFAULT false,
  privacy_consent_at timestamptz NOT NULL,
  care_level_consent_at timestamptz,
  consent_version text NOT NULL DEFAULT 'future-care-interest-v1',
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (contact_preference = 'email' AND contact_email IS NOT NULL AND contact_phone IS NULL)
    OR (contact_preference = 'phone' AND contact_phone IS NOT NULL AND contact_email IS NULL)
  ),
  CHECK (NOT callback_requested OR contact_preference = 'phone'),
  CHECK (care_level IS NULL OR care_level_consent_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS future_care_interest_created_idx
  ON public.future_care_interest_submissions (created_at DESC);

ALTER TABLE public.future_care_interest_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.future_care_interest_submissions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.future_care_interest_submissions TO service_role;

CREATE OR REPLACE FUNCTION public.submit_future_care_interest(
  p_postal_code text,
  p_service_category text,
  p_desired_start_date date,
  p_contact_preference text,
  p_contact_email text,
  p_contact_phone text,
  p_care_level smallint,
  p_callback_requested boolean,
  p_privacy_consent boolean,
  p_care_level_consent boolean,
  p_honeypot text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_phone text;
  v_phone_digits text;
  v_rate_key text;
  v_id uuid;
BEGIN
  IF NOT coalesce(public.feature_enabled('future_care_interest'), false) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'feature_disabled';
  END IF;

  IF nullif(trim(coalesce(p_honeypot, '')), '') IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'invalid_submission';
  END IF;

  IF p_postal_code IS NULL OR p_postal_code !~ '^[0-9]{5}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_postal_code';
  END IF;

  IF p_service_category IS NULL OR p_service_category NOT IN (
    'ambulante_pflege',
    'tagespflege',
    'kurzzeitpflege',
    'vollstationaere_pflege',
    'betreutes_wohnen'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_service_category';
  END IF;

  IF p_desired_start_date IS NOT NULL AND p_desired_start_date < current_date THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_start_date';
  END IF;

  IF p_privacy_consent IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'privacy_consent_required';
  END IF;

  IF p_care_level IS NOT NULL AND (
    p_care_level NOT BETWEEN 1 AND 5 OR p_care_level_consent IS DISTINCT FROM true
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'care_level_consent_required';
  END IF;

  IF p_contact_preference = 'email' THEN
    v_email := lower(trim(coalesce(p_contact_email, '')));
    IF length(v_email) > 254 OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'valid_email_required';
    END IF;
    v_phone := NULL;
  ELSIF p_contact_preference = 'phone' THEN
    v_phone := trim(coalesce(p_contact_phone, ''));
    IF length(v_phone) < 7 OR length(v_phone) > 30 OR v_phone !~ '^\+?[0-9][0-9 ()./-]{6,29}$' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'valid_phone_required';
    END IF;
    v_email := NULL;
  ELSE
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_contact_preference';
  END IF;

  IF coalesce(p_callback_requested, false) AND p_contact_preference <> 'phone' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'callback_requires_phone';
  END IF;

  v_phone_digits := CASE WHEN v_phone IS NULL THEN NULL ELSE regexp_replace(v_phone, '[^0-9]', '', 'g') END;
  v_rate_key := coalesce(v_email, v_phone_digits);
  PERFORM pg_advisory_xact_lock(hashtext('future-care-interest:' || v_rate_key));

  IF EXISTS (
    SELECT 1
    FROM public.future_care_interest_submissions AS prior
    WHERE prior.created_at > now() - interval '24 hours'
      AND (
        (v_email IS NOT NULL AND prior.contact_email = v_email)
        OR (
          v_phone_digits IS NOT NULL
          AND regexp_replace(coalesce(prior.contact_phone, ''), '[^0-9]', '', 'g') = v_phone_digits
        )
      )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'duplicate_submission';
  END IF;

  INSERT INTO public.future_care_interest_submissions (
    requester_id,
    postal_code,
    service_category,
    desired_start_date,
    contact_preference,
    contact_email,
    contact_phone,
    care_level,
    callback_requested,
    privacy_consent_at,
    care_level_consent_at,
    consent_version
  )
  VALUES (
    auth.uid(),
    p_postal_code,
    p_service_category,
    p_desired_start_date,
    p_contact_preference,
    v_email,
    v_phone,
    p_care_level,
    coalesce(p_callback_requested, false),
    now(),
    CASE WHEN p_care_level IS NOT NULL THEN now() ELSE NULL END,
    'future-care-interest-v1'
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_future_care_interest(
  text, text, date, text, text, text, smallint, boolean, boolean, boolean, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_future_care_interest(
  text, text, date, text, text, text, smallint, boolean, boolean, boolean, text
) TO anon, authenticated;
