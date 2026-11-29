CREATE OR REPLACE FUNCTION public.integration_claim_event_by_id(p_event_id uuid)
RETURNS TABLE (
  id uuid,
  type text,
  version smallint,
  occurred_at timestamptz,
  entity_type text,
  entity_id uuid,
  organization_id uuid,
  data jsonb,
  attempt integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  UPDATE public.platform_events e
  SET
    attempts = e.attempts + 1,
    locked_until = now() + interval '5 minutes'
  WHERE e.id = p_event_id
    AND e.delivery_status <> 'delivered'
    AND e.attempts < 10
    AND (e.locked_until IS NULL OR e.locked_until < now())
  RETURNING
    e.id,
    e.event_type,
    e.version,
    e.occurred_at,
    e.entity_type,
    e.entity_id,
    e.organization_id,
    e.data,
    e.attempts;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.integration_claim_event_by_id(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.integration_claim_event_by_id(uuid)
TO service_role;
