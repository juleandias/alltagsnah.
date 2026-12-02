-- Provider invoices are private to their organization and the authorized
-- recipient's family. All writes and financial calculations go through RPCs.

CREATE TABLE IF NOT EXISTS public.invoice_settings (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  company_name text NOT NULL DEFAULT '',
  street text NOT NULL DEFAULT '',
  postal_code text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  tax_number text NOT NULL DEFAULT '',
  vat_id text NOT NULL DEFAULT '',
  tax_rate_basis_points integer NOT NULL DEFAULT 0
    CHECK (tax_rate_basis_points BETWEEN 0 AND 10000),
  tax_note text NOT NULL DEFAULT '',
  payment_details text NOT NULL DEFAULT '',
  payment_terms_days integer NOT NULL DEFAULT 14
    CHECK (payment_terms_days BETWEEN 1 AND 90),
  invoice_prefix text NOT NULL DEFAULT 'INV'
    CHECK (invoice_prefix ~ '^[A-Z0-9]{1,8}$'),
  next_invoice_sequence integer NOT NULL DEFAULT 1
    CHECK (next_invoice_sequence BETWEEN 1 AND 999999999),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  recipient_id uuid NOT NULL REFERENCES public.care_recipients(id) ON DELETE RESTRICT,
  invoice_number text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'issued', 'paid')),
  invoice_date date,
  due_date date,
  currency text NOT NULL DEFAULT 'EUR' CHECK (currency = 'EUR'),
  recipient_name text NOT NULL DEFAULT '',
  recipient_street text NOT NULL DEFAULT '',
  recipient_postal_code text NOT NULL DEFAULT '',
  recipient_city text NOT NULL DEFAULT '',
  provider_name text NOT NULL DEFAULT '',
  provider_street text NOT NULL DEFAULT '',
  provider_postal_code text NOT NULL DEFAULT '',
  provider_city text NOT NULL DEFAULT '',
  provider_email text NOT NULL DEFAULT '',
  provider_phone text NOT NULL DEFAULT '',
  provider_tax_number text NOT NULL DEFAULT '',
  provider_vat_id text NOT NULL DEFAULT '',
  provider_payment_details text NOT NULL DEFAULT '',
  provider_tax_note text NOT NULL DEFAULT '',
  tax_rate_basis_points integer NOT NULL DEFAULT 0
    CHECK (tax_rate_basis_points BETWEEN 0 AND 10000),
  net_total_cents bigint NOT NULL DEFAULT 0 CHECK (net_total_cents >= 0),
  tax_total_cents bigint NOT NULL DEFAULT 0 CHECK (tax_total_cents >= 0),
  gross_total_cents bigint NOT NULL DEFAULT 0 CHECK (gross_total_cents >= 0),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  draft_reviewed_at timestamptz,
  issued_at timestamptz,
  paid_at timestamptz,
  CONSTRAINT invoices_org_number_unique UNIQUE (organization_id, invoice_number),
  CONSTRAINT invoices_issue_snapshot_check CHECK (
    status = 'draft'
    OR (
      invoice_number IS NOT NULL
      AND invoice_date IS NOT NULL
      AND due_date IS NOT NULL
      AND issued_at IS NOT NULL
      AND char_length(btrim(recipient_name)) > 0
      AND char_length(btrim(recipient_street)) > 0
      AND char_length(btrim(recipient_postal_code)) > 0
      AND char_length(btrim(recipient_city)) > 0
      AND char_length(btrim(provider_name)) > 0
      AND char_length(btrim(provider_street)) > 0
      AND char_length(btrim(provider_postal_code)) > 0
      AND char_length(btrim(provider_city)) > 0
    )
  ),
  CONSTRAINT invoices_paid_timestamp_check CHECK (
    (status = 'paid' AND paid_at IS NOT NULL)
    OR (status <> 'paid' AND paid_at IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS invoices_org_history_idx
  ON public.invoices (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS invoices_recipient_history_idx
  ON public.invoices (recipient_id, invoice_date DESC);

CREATE TABLE IF NOT EXISTS public.invoice_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  service_record_id uuid REFERENCES public.service_records(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('hourly', 'fixed', 'additional', 'discount')),
  description text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 1 AND 240),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0 AND quantity <= 1000000),
  unit text NOT NULL CHECK (char_length(btrim(unit)) BETWEEN 1 AND 24),
  unit_price_cents bigint NOT NULL CHECK (unit_price_cents >= 0 AND unit_price_cents <= 1000000000),
  line_total_cents bigint NOT NULL,
  recorded_duration_minutes integer CHECK (recorded_duration_minutes IS NULL OR recorded_duration_minutes > 0),
  position smallint NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 99),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind <> 'discount' OR unit_price_cents > 0),
  CHECK (service_record_id IS NULL OR kind IN ('hourly', 'fixed'))
);

CREATE UNIQUE INDEX IF NOT EXISTS invoice_lines_service_record_unique
  ON public.invoice_lines (service_record_id)
  WHERE service_record_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS invoice_lines_invoice_position_idx
  ON public.invoice_lines (invoice_id, position, created_at);

ALTER TABLE public.invoice_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_lines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Provider managers read invoice settings" ON public.invoice_settings;
CREATE POLICY "Provider managers read invoice settings"
  ON public.invoice_settings FOR SELECT TO authenticated
  USING (public.is_org_admin(organization_id));

DROP POLICY IF EXISTS "Provider and recipient read invoices" ON public.invoices;
CREATE POLICY "Provider and recipient read invoices"
  ON public.invoices FOR SELECT TO authenticated
  USING (
    public.is_org_admin(organization_id)
    OR (status <> 'draft' AND public.can_access_recipient(recipient_id))
  );

DROP POLICY IF EXISTS "Provider and recipient read invoice lines" ON public.invoice_lines;
CREATE POLICY "Provider and recipient read invoice lines"
  ON public.invoice_lines FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = invoice_id
        AND (
          public.is_org_admin(i.organization_id)
          OR (i.status <> 'draft' AND public.can_access_recipient(i.recipient_id))
        )
    )
  );

REVOKE ALL ON public.invoice_settings, public.invoices, public.invoice_lines
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.invoice_settings, public.invoices, public.invoice_lines
  TO authenticated;

CREATE OR REPLACE FUNCTION public.save_invoice_settings(
  p_organization_id uuid,
  p_settings jsonb
)
RETURNS public.invoice_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result public.invoice_settings;
  v_prefix text := upper(btrim(coalesce(p_settings->>'invoice_prefix', '')));
  v_sequence integer := coalesce(nullif(p_settings->>'next_invoice_sequence', '')::integer, 1);
  v_max_used integer;
BEGIN
  IF NOT public.is_org_admin(p_organization_id) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_settings IS NULL OR jsonb_typeof(p_settings) <> 'object' THEN
    RAISE EXCEPTION 'Invalid invoice settings';
  END IF;
  PERFORM 1 FROM public.invoice_settings
    WHERE organization_id = p_organization_id
    FOR UPDATE;
  IF char_length(btrim(coalesce(p_settings->>'company_name', ''))) NOT BETWEEN 2 AND 160
    OR char_length(btrim(coalesce(p_settings->>'street', ''))) > 200
    OR char_length(btrim(coalesce(p_settings->>'postal_code', ''))) > 20
    OR char_length(btrim(coalesce(p_settings->>'city', ''))) > 100
    OR char_length(btrim(coalesce(p_settings->>'email', ''))) > 200
    OR char_length(btrim(coalesce(p_settings->>'phone', ''))) > 40
    OR char_length(btrim(coalesce(p_settings->>'tax_number', ''))) > 80
    OR char_length(btrim(coalesce(p_settings->>'vat_id', ''))) > 80
    OR char_length(btrim(coalesce(p_settings->>'payment_details', ''))) > 1000
    OR char_length(btrim(coalesce(p_settings->>'tax_note', ''))) > 500
    OR v_prefix !~ '^[A-Z0-9]{1,8}$'
    OR v_sequence NOT BETWEEN 1 AND 999999999 THEN
    RAISE EXCEPTION 'Invalid invoice settings';
  END IF;
  IF coalesce((p_settings->>'tax_rate_basis_points')::integer, -1) NOT BETWEEN 0 AND 10000
    OR coalesce((p_settings->>'payment_terms_days')::integer, -1) NOT BETWEEN 1 AND 90 THEN
    RAISE EXCEPTION 'Invalid invoice settings';
  END IF;

  SELECT coalesce(max(substring(i.invoice_number FROM '^[A-Z0-9]+-([0-9]+)$')::integer), 0)
    INTO v_max_used
    FROM public.invoices i
    WHERE i.organization_id = p_organization_id
      AND i.invoice_number ~ ('^' || v_prefix || '-[0-9]+$');
  IF v_sequence <= v_max_used THEN
    RAISE EXCEPTION 'Invoice sequence must be greater than the last issued number';
  END IF;

  INSERT INTO public.invoice_settings (
    organization_id, company_name, street, postal_code, city, email, phone,
    tax_number, vat_id, tax_rate_basis_points, tax_note, payment_details,
    payment_terms_days, invoice_prefix, next_invoice_sequence, updated_at, updated_by
  ) VALUES (
    p_organization_id,
    btrim(p_settings->>'company_name'),
    btrim(coalesce(p_settings->>'street', '')),
    btrim(coalesce(p_settings->>'postal_code', '')),
    btrim(coalesce(p_settings->>'city', '')),
    btrim(coalesce(p_settings->>'email', '')),
    btrim(coalesce(p_settings->>'phone', '')),
    btrim(coalesce(p_settings->>'tax_number', '')),
    btrim(coalesce(p_settings->>'vat_id', '')),
    (p_settings->>'tax_rate_basis_points')::integer,
    btrim(coalesce(p_settings->>'tax_note', '')),
    btrim(coalesce(p_settings->>'payment_details', '')),
    (p_settings->>'payment_terms_days')::integer,
    v_prefix,
    v_sequence,
    now(),
    auth.uid()
  )
  ON CONFLICT (organization_id) DO UPDATE SET
    company_name = EXCLUDED.company_name,
    street = EXCLUDED.street,
    postal_code = EXCLUDED.postal_code,
    city = EXCLUDED.city,
    email = EXCLUDED.email,
    phone = EXCLUDED.phone,
    tax_number = EXCLUDED.tax_number,
    vat_id = EXCLUDED.vat_id,
    tax_rate_basis_points = EXCLUDED.tax_rate_basis_points,
    tax_note = EXCLUDED.tax_note,
    payment_details = EXCLUDED.payment_details,
    payment_terms_days = EXCLUDED.payment_terms_days,
    invoice_prefix = EXCLUDED.invoice_prefix,
    next_invoice_sequence = EXCLUDED.next_invoice_sequence,
    updated_at = now(),
    updated_by = auth.uid()
  RETURNING * INTO v_result;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_invoice_draft(p_service_record_ids uuid[])
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_org uuid;
  v_recipient uuid;
  v_invoice uuid;
  v_found integer;
  v_requested integer;
  v_record record;
  v_settings public.invoice_settings;
  v_duration integer;
  v_rate_cents bigint;
  v_position smallint := 0;
BEGIN
  IF p_service_record_ids IS NULL OR cardinality(p_service_record_ids) NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'Select between 1 and 20 released service records';
  END IF;
  SELECT count(DISTINCT id) INTO v_requested FROM unnest(p_service_record_ids) AS selected(id);
  IF v_requested <> cardinality(p_service_record_ids) THEN
    RAISE EXCEPTION 'Duplicate service record';
  END IF;

  PERFORM sr.id
    FROM public.service_records sr
    WHERE sr.id = ANY(p_service_record_ids)
      AND sr.status = 'released'
      AND public.is_org_admin(sr.organization_id)
    ORDER BY sr.id
    FOR UPDATE;
  SELECT sr.organization_id, b.recipient_id
    INTO v_org, v_recipient
    FROM public.service_records sr
    JOIN public.appointments a ON a.id = sr.appointment_id
    JOIN public.bookings b ON b.id = a.booking_id
    WHERE sr.id = p_service_record_ids[1]
      AND sr.status = 'released'
      AND public.is_org_admin(sr.organization_id);
  IF v_org IS NULL OR v_recipient IS NULL THEN
    RAISE EXCEPTION 'Released service record not found or not authorized';
  END IF;

  SELECT count(*) INTO v_found
    FROM public.service_records sr
    JOIN public.appointments a ON a.id = sr.appointment_id
    JOIN public.bookings b ON b.id = a.booking_id
    WHERE sr.id = ANY(p_service_record_ids)
      AND sr.organization_id = v_org
      AND b.recipient_id = v_recipient
      AND sr.status = 'released';
  IF v_found <> v_requested THEN
    RAISE EXCEPTION 'All records must belong to the same customer and provider';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.invoice_lines il
    WHERE il.service_record_id = ANY(p_service_record_ids)
  ) THEN
    RAISE EXCEPTION 'A selected service record is already reserved by an invoice';
  END IF;

  INSERT INTO public.invoice_settings (organization_id, company_name, street, postal_code, city, email, phone)
    SELECT o.id, o.name, o.street, o.postal_code, o.city, o.email, o.phone
    FROM public.organizations o
    WHERE o.id = v_org
    ON CONFLICT (organization_id) DO NOTHING;
  SELECT * INTO v_settings FROM public.invoice_settings WHERE organization_id = v_org;

  INSERT INTO public.invoices (
    organization_id, recipient_id, recipient_name, recipient_street,
    recipient_postal_code, recipient_city, tax_rate_basis_points
  )
  SELECT v_org, r.id, r.full_name, r.street, r.postal_code, r.city, v_settings.tax_rate_basis_points
  FROM public.care_recipients r
  WHERE r.id = v_recipient
  RETURNING id INTO v_invoice;

  FOR v_record IN
    SELECT sr.id, sr.started_at, sr.ended_at, b.preferred_date,
           sc.name AS category_name, ps.price_per_hour
    FROM public.service_records sr
    JOIN public.appointments a ON a.id = sr.appointment_id
    JOIN public.bookings b ON b.id = a.booking_id
    JOIN public.service_categories sc ON sc.id = b.category_id
    LEFT JOIN public.provider_services ps
      ON ps.organization_id = sr.organization_id AND ps.category_id = b.category_id
    WHERE sr.id = ANY(p_service_record_ids)
    ORDER BY b.preferred_date, sr.started_at, sr.id
  LOOP
    IF v_record.price_per_hour IS NULL THEN
      RAISE EXCEPTION 'No configured hourly rate exists for service "%"', v_record.category_name;
    END IF;
    v_duration := greatest(1, round(extract(epoch FROM (v_record.ended_at - v_record.started_at)) / 60)::integer);
    v_rate_cents := round(v_record.price_per_hour * 100)::bigint;
    INSERT INTO public.invoice_lines (
      invoice_id, service_record_id, kind, description, quantity, unit,
      unit_price_cents, line_total_cents, recorded_duration_minutes, position
    ) VALUES (
      v_invoice,
      v_record.id,
      'hourly',
      v_record.category_name || ' · ' || to_char(v_record.preferred_date, 'DD.MM.YYYY'),
      v_duration,
      'Minuten',
      v_rate_cents,
      round(v_duration::numeric * v_rate_cents::numeric / 60)::bigint,
      v_duration,
      v_position
    );
    v_position := v_position + 1;
  END LOOP;

  RETURN v_invoice;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_invoice_draft(
  p_invoice_id uuid,
  p_lines jsonb,
  p_recipient_name text,
  p_recipient_street text,
  p_recipient_postal_code text,
  p_recipient_city text,
  p_tax_rate_basis_points integer
)
RETURNS public.invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_invoice public.invoices;
  v_item jsonb;
  v_kind text;
  v_description text;
  v_unit text;
  v_quantity numeric;
  v_price bigint;
  v_source uuid;
  v_net bigint;
  v_tax bigint;
BEGIN
  SELECT * INTO v_invoice FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF v_invoice.id IS NULL OR NOT public.is_org_admin(v_invoice.organization_id) OR v_invoice.status <> 'draft' THEN
    RAISE EXCEPTION 'Draft invoice not found or not authorized';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' THEN
    RAISE EXCEPTION 'Invalid invoice draft';
  END IF;
  IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 40
    OR p_tax_rate_basis_points IS NULL
    OR p_tax_rate_basis_points NOT BETWEEN 0 AND 10000
    OR char_length(btrim(coalesce(p_recipient_name, ''))) NOT BETWEEN 1 AND 160
    OR char_length(btrim(coalesce(p_recipient_street, ''))) > 200
    OR char_length(btrim(coalesce(p_recipient_postal_code, ''))) > 20
    OR char_length(btrim(coalesce(p_recipient_city, ''))) > 100 THEN
    RAISE EXCEPTION 'Invalid invoice draft';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_lines)
  LOOP
    v_kind := v_item->>'kind';
    v_description := btrim(coalesce(v_item->>'description', ''));
    v_unit := btrim(coalesce(v_item->>'unit', ''));
    v_quantity := (v_item->>'quantity')::numeric;
    v_price := (v_item->>'unit_price_cents')::bigint;
    v_source := nullif(v_item->>'service_record_id', '')::uuid;
    IF v_kind IS NULL OR v_quantity IS NULL OR v_price IS NULL
      OR v_kind NOT IN ('hourly', 'fixed', 'additional', 'discount')
      OR char_length(v_description) NOT BETWEEN 1 AND 240
      OR char_length(v_unit) NOT BETWEEN 1 AND 24
      OR v_quantity <= 0 OR v_quantity > 1000000 OR round(v_quantity, 3) <> v_quantity
      OR v_price < 0 OR v_price > 1000000000
      OR (v_kind = 'discount' AND v_price = 0)
      OR (v_source IS NOT NULL AND v_kind NOT IN ('hourly', 'fixed'))
      OR (v_source IS NOT NULL AND (
        NOT EXISTS (
          SELECT 1
          FROM public.service_records sr
          JOIN public.appointments a ON a.id = sr.appointment_id
          JOIN public.bookings b ON b.id = a.booking_id
          WHERE sr.id = v_source
            AND sr.status = 'released'
            AND sr.organization_id = v_invoice.organization_id
            AND b.recipient_id = v_invoice.recipient_id
        )
        OR EXISTS (
          SELECT 1 FROM public.invoice_lines il
          WHERE il.service_record_id = v_source AND il.invoice_id <> p_invoice_id
        )
      )) THEN
      RAISE EXCEPTION 'Invalid invoice line';
    END IF;
  END LOOP;
  IF (
    SELECT count(*) <> count(DISTINCT nullif(value->>'service_record_id', ''))
    FROM jsonb_array_elements(p_lines)
    WHERE nullif(value->>'service_record_id', '') IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'A service record can appear only once';
  END IF;

  DELETE FROM public.invoice_lines WHERE invoice_id = p_invoice_id;
  INSERT INTO public.invoice_lines (
    invoice_id, service_record_id, kind, description, quantity, unit,
    unit_price_cents, line_total_cents, recorded_duration_minutes, position
  )
  SELECT
    p_invoice_id,
    nullif(value->>'service_record_id', '')::uuid,
    value->>'kind',
    btrim(value->>'description'),
    (value->>'quantity')::numeric,
    btrim(value->>'unit'),
    (value->>'unit_price_cents')::bigint,
    CASE value->>'kind'
      WHEN 'hourly' THEN round((value->>'quantity')::numeric * (value->>'unit_price_cents')::numeric / 60)::bigint
      WHEN 'discount' THEN -round((value->>'quantity')::numeric * (value->>'unit_price_cents')::bigint)::bigint
      ELSE round((value->>'quantity')::numeric * (value->>'unit_price_cents')::bigint)::bigint
    END,
    source_record.duration_minutes,
    (ordinality - 1)::smallint
  FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS lines(value, ordinality)
  LEFT JOIN LATERAL (
    SELECT greatest(1, round(extract(epoch FROM (sr.ended_at - sr.started_at)) / 60)::integer) AS duration_minutes
    FROM public.service_records sr
    WHERE sr.id = nullif(value->>'service_record_id', '')::uuid
  ) source_record ON true;

  SELECT coalesce(sum(line_total_cents), 0)::bigint INTO v_net
    FROM public.invoice_lines WHERE invoice_id = p_invoice_id;
  IF v_net < 0 THEN
    RAISE EXCEPTION 'Discounts cannot exceed the invoice subtotal';
  END IF;
  v_tax := round(v_net::numeric * p_tax_rate_basis_points / 10000)::bigint;

  UPDATE public.invoices SET
    recipient_name = btrim(p_recipient_name),
    recipient_street = btrim(coalesce(p_recipient_street, '')),
    recipient_postal_code = btrim(coalesce(p_recipient_postal_code, '')),
    recipient_city = btrim(coalesce(p_recipient_city, '')),
    tax_rate_basis_points = p_tax_rate_basis_points,
    net_total_cents = v_net,
    tax_total_cents = v_tax,
    gross_total_cents = v_net + v_tax,
    draft_reviewed_at = now(),
    updated_at = now()
  WHERE id = p_invoice_id
  RETURNING * INTO v_invoice;
  RETURN v_invoice;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_invoice_draft(p_invoice_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_invoice public.invoices;
BEGIN
  SELECT * INTO v_invoice FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF v_invoice.id IS NULL OR NOT public.is_org_admin(v_invoice.organization_id) OR v_invoice.status <> 'draft' THEN
    RAISE EXCEPTION 'Draft invoice not found or not authorized';
  END IF;
  DELETE FROM public.invoices WHERE id = p_invoice_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.issue_invoice(p_invoice_id uuid)
RETURNS public.invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_invoice public.invoices;
  v_settings public.invoice_settings;
  v_number text;
  v_net bigint;
  v_tax bigint;
BEGIN
  SELECT * INTO v_invoice FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF v_invoice.id IS NULL OR NOT public.is_org_admin(v_invoice.organization_id) OR v_invoice.status <> 'draft' THEN
    RAISE EXCEPTION 'Draft invoice not found or not authorized';
  END IF;
  IF v_invoice.draft_reviewed_at IS NULL THEN
    RAISE EXCEPTION 'Review and save the invoice draft before issuing';
  END IF;
  SELECT * INTO v_settings
    FROM public.invoice_settings
    WHERE organization_id = v_invoice.organization_id
    FOR UPDATE;
  IF v_settings.organization_id IS NULL
    OR char_length(btrim(v_settings.company_name)) < 2
    OR char_length(btrim(v_settings.street)) = 0
    OR char_length(btrim(v_settings.postal_code)) = 0
    OR char_length(btrim(v_settings.city)) = 0 THEN
    RAISE EXCEPTION 'Complete provider invoice details before issuing';
  END IF;
  IF char_length(btrim(v_invoice.recipient_name)) = 0
    OR char_length(btrim(v_invoice.recipient_street)) = 0
    OR char_length(btrim(v_invoice.recipient_postal_code)) = 0
    OR char_length(btrim(v_invoice.recipient_city)) = 0 THEN
    RAISE EXCEPTION 'Complete the customer billing address before issuing';
  END IF;
  SELECT coalesce(sum(line_total_cents), 0)::bigint INTO v_net
    FROM public.invoice_lines WHERE invoice_id = p_invoice_id;
  IF NOT EXISTS (SELECT 1 FROM public.invoice_lines WHERE invoice_id = p_invoice_id) OR v_net < 0 THEN
    RAISE EXCEPTION 'Invoice needs at least one valid line';
  END IF;
  IF v_settings.next_invoice_sequence >= 999999999 THEN
    RAISE EXCEPTION 'Invoice sequence exhausted; update the next number in invoice settings';
  END IF;

  v_number := v_settings.invoice_prefix || '-' || lpad(v_settings.next_invoice_sequence::text, 6, '0');
  v_tax := round(v_net::numeric * v_invoice.tax_rate_basis_points / 10000)::bigint;
  UPDATE public.invoice_settings
    SET next_invoice_sequence = next_invoice_sequence + 1, updated_at = now()
    WHERE organization_id = v_invoice.organization_id;
  UPDATE public.invoices SET
    invoice_number = v_number,
    status = 'issued',
    invoice_date = (now() AT TIME ZONE 'Europe/Berlin')::date,
    due_date = (now() AT TIME ZONE 'Europe/Berlin')::date + v_settings.payment_terms_days,
    provider_name = v_settings.company_name,
    provider_street = v_settings.street,
    provider_postal_code = v_settings.postal_code,
    provider_city = v_settings.city,
    provider_email = v_settings.email,
    provider_phone = v_settings.phone,
    provider_tax_number = v_settings.tax_number,
    provider_vat_id = v_settings.vat_id,
    provider_payment_details = v_settings.payment_details,
    provider_tax_note = v_settings.tax_note,
    net_total_cents = v_net,
    tax_total_cents = v_tax,
    gross_total_cents = v_net + v_tax,
    issued_at = now(),
    updated_at = now()
    WHERE id = p_invoice_id
    RETURNING * INTO v_invoice;
  RETURN v_invoice;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_invoice_paid(p_invoice_id uuid)
RETURNS public.invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_invoice public.invoices;
BEGIN
  SELECT * INTO v_invoice FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF v_invoice.id IS NULL OR NOT public.is_org_admin(v_invoice.organization_id) OR v_invoice.status <> 'issued' THEN
    RAISE EXCEPTION 'Issued invoice not found or not authorized';
  END IF;
  UPDATE public.invoices
    SET status = 'paid', paid_at = now(), updated_at = now()
    WHERE id = p_invoice_id
    RETURNING * INTO v_invoice;
  RETURN v_invoice;
END;
$$;

REVOKE ALL ON FUNCTION public.save_invoice_settings(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_invoice_draft(uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_invoice_draft(uuid, jsonb, text, text, text, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_invoice_draft(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.issue_invoice(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_invoice_paid(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_invoice_settings(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_invoice_draft(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_invoice_draft(uuid, jsonb, text, text, text, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_invoice_draft(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.issue_invoice(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_invoice_paid(uuid) TO authenticated;
