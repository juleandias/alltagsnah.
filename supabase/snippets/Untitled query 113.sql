SELECT
  id,
  event_type,
  entity_id,
  data,
  delivery_status,
  attempts,
  occurred_at
FROM public.platform_events
ORDER BY occurred_at DESC
LIMIT 5;