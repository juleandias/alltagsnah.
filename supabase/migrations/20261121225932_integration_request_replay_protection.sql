/*
# Replay protection and rate limiting for the automation interface (n8n)

## Background
The automation interface (`integration-events`) is prepared for n8n but stays
switched off. Before it can be used, every request must be signed, recent,
used only once, and limited in volume.

## New table
- `integration_request_log`
  - `signature` (text, primary key): signature of one accepted request; a
    second request with the same signature is a replay and is refused.
  - `seen_at` (timestamptz): when the request arrived.
  Contains no personal data. Rows older than one day are removed
  automatically (signed requests are only valid for 5 minutes anyway).

## New function
- `integration_register_request(p_signature text)` returns:
  - 'ok' – first use, recorded
  - 'replay' – this signed request was already used
  - 'rate_limited' – more than 60 requests in the last minute
  The check and the insert are a single atomic statement.

## Security
1. RLS enabled with NO policies: browsers (anon/authenticated) cannot access
   the table at all. Only the server-side function role (service_role) has
   grants.
2. The function is executable by service_role only.
*/

CREATE TABLE IF NOT EXISTS public.integration_request_log (
  signature text PRIMARY KEY,
  seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS integration_request_log_seen_at_idx ON public.integration_request_log (seen_at);

ALTER TABLE public.integration_request_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.integration_request_log FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.integration_request_log TO service_role;

CREATE OR REPLACE FUNCTION public.integration_register_request(p_signature text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inserted int;
BEGIN
  IF p_signature IS NULL OR p_signature !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid signature';
  END IF;

  DELETE FROM public.integration_request_log WHERE seen_at < now() - interval '1 day';

  IF (SELECT count(*) FROM public.integration_request_log WHERE seen_at > now() - interval '1 minute') >= 60 THEN
    RETURN 'rate_limited';
  END IF;

  INSERT INTO public.integration_request_log (signature) VALUES (p_signature)
  ON CONFLICT (signature) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    RETURN 'replay';
  END IF;
  RETURN 'ok';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.integration_register_request(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.integration_register_request(text) TO service_role;
