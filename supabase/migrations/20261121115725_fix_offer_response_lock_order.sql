/*
# Fix lock ordering in respond_to_care_request_offer

1. Problem
- The function locked the offer row first and the care request second, while the
  accepting provider then updates the other providers' offers. Two providers accepting
  at the same time could deadlock (each holding a lock the other needs). Postgres would
  abort one with a deadlock error after ~1s: still only one booking, but an unclear error.

2. Fix
- Lock order is now: care request -> all its offers (in id order) -> work.
  This is the same order used by cancel_care_request, admin_offer_care_request and
  match_care_request, so concurrent calls queue up instead of deadlocking.
- The loser now receives the clear 'No longer available' error.

3. Security
- Unchanged: caller must be an admin of the offer's organization, organization must be
  active (verified), request must still be open. EXECUTE remains authenticated-only.
*/

CREATE OR REPLACE FUNCTION public.respond_to_care_request_offer(p_offer uuid, p_accept boolean, p_note text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request uuid;
  o care_request_offers%ROWTYPE;
  r care_requests%ROWTYPE;
  v_booking uuid;
  v_note text := left(coalesce(p_note, ''), 1000);
BEGIN
  SELECT request_id INTO v_request FROM care_request_offers WHERE id = p_offer;
  IF v_request IS NULL THEN RAISE EXCEPTION 'Not authorized'; END IF;

  SELECT * INTO r FROM care_requests WHERE id = v_request FOR UPDATE;
  PERFORM 1 FROM care_request_offers WHERE request_id = v_request ORDER BY id FOR UPDATE;
  SELECT * INTO o FROM care_request_offers WHERE id = p_offer;

  IF o.id IS NULL OR NOT is_org_admin(o.organization_id) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF o.status <> 'offered' THEN RAISE EXCEPTION 'No longer available'; END IF;

  IF NOT p_accept THEN
    UPDATE care_request_offers SET status = 'declined', note = v_note, responded_at = now(), responded_by = auth.uid()
    WHERE id = o.id;
    IF r.matching_status = 'offered' AND NOT EXISTS (
      SELECT 1 FROM care_request_offers WHERE request_id = r.id AND status = 'offered') THEN
      UPDATE care_requests SET matching_status = 'no_match' WHERE id = r.id;
    END IF;
    PERFORM log_audit('care_request.offer_declined', 'care_request', r.id, o.organization_id, '{}'::jsonb);
    RETURN NULL;
  END IF;

  IF r.matching_status <> 'offered' OR r.booking_id IS NOT NULL OR r.confirmation_status <> 'confirmed' THEN
    RAISE EXCEPTION 'No longer available';
  END IF;
  IF r.recipient_id IS NULL OR r.category_id IS NULL OR r.preferred_date IS NULL
     OR r.time_from IS NULL OR r.time_to IS NULL OR r.duration_minutes IS NULL THEN
    RAISE EXCEPTION 'Request incomplete';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM organizations WHERE id = o.organization_id AND status = 'active') THEN
    RAISE EXCEPTION 'Organization not verified';
  END IF;

  INSERT INTO bookings (recipient_id, organization_id, category_id, requested_by, frequency,
    preferred_date, time_from, time_to, duration_minutes, notes, status, provider_note)
  VALUES (r.recipient_id, o.organization_id, r.category_id, r.created_by, r.frequency,
    r.preferred_date, r.time_from, r.time_to, r.duration_minutes, r.description, 'confirmed', v_note)
  RETURNING id INTO v_booking;
  PERFORM log_booking_event(v_booking, 'confirmed', v_note);

  UPDATE care_requests SET matching_status = 'accepted', organization_id = o.organization_id, booking_id = v_booking
  WHERE id = r.id;
  UPDATE care_request_offers SET status = 'accepted', note = v_note, responded_at = now(), responded_by = auth.uid()
  WHERE id = o.id;
  UPDATE care_request_offers SET status = 'withdrawn', responded_at = now()
  WHERE request_id = r.id AND id <> o.id AND status = 'offered';
  PERFORM log_audit('care_request.accepted', 'care_request', r.id, o.organization_id,
    jsonb_build_object('booking_id', v_booking));
  RETURN v_booking;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.respond_to_care_request_offer(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_to_care_request_offer(uuid, boolean, text) TO authenticated;
