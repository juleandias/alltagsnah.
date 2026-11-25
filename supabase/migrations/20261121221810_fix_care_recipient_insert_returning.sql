/*
# Fix: families could not add a relative (regression from Stage 3)

## Problem
1. The read rule on `care_recipients` only called `can_access_recipient(id)`.
2. That helper looks the row up in `care_recipients` itself. During an INSERT that
   returns the new row, the helper's snapshot cannot see the row being inserted, so the
   read-back check failed and the whole insert was rejected with an RLS error.

## Change
1. The SELECT policy now also contains the creator check inline:
   `created_by = auth.uid()` AND the caller's account type is family or senior.
2. This is exactly the first branch of `can_access_recipient`, so nobody gains access
   they did not already have. The type check still blocks provider/helper accounts.

## Security
- RLS stays enabled; the RESTRICTIVE `mfa_required_*` policies are untouched.
- No grants changed.
*/

DROP POLICY IF EXISTS "Family and booked providers read recipients" ON public.care_recipients;
CREATE POLICY "Family and booked providers read recipients"
ON public.care_recipients FOR SELECT
TO authenticated
USING (
  (created_by = auth.uid() AND (SELECT public.current_account_type()) IN ('family', 'senior'))
  OR public.can_access_recipient(id)
  OR public.provider_has_recipient(id)
);
