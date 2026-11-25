/*
# Keep cleanup of unregistered uploads working under quarantine

## Background
Deleting a file through the storage API also requires read permission on it.
The quarantine migration removed the uploader's read access to their own
unregistered uploads, which would break the cleanup the app performs when
saving a document fails or after a document entry is deleted.

## Changes
1. New helper `public.document_path_registered(p_name)` (SECURITY DEFINER):
   true when any document entry uses this file path, independent of who can
   see that entry.
2. `documents_read_registered` on `storage.objects` now allows:
   - files whose document entry is visible to the caller AND 'available', or
   - the uploader's own file in a folder they manage that has NO document
     entry (needed for cleanup).
   Quarantined and rejected files (which always have an entry) remain
   unreadable for everyone.

## Security
Stricter than before Stage 5: the earlier policy allowed reading any
registered file regardless of verification status. The helper only returns
a boolean; EXECUTE is revoked from PUBLIC and anon.
*/

CREATE OR REPLACE FUNCTION public.document_path_registered(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.documents d WHERE d.storage_path = p_name);
$$;

REVOKE EXECUTE ON FUNCTION public.document_path_registered(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.document_path_registered(text) TO authenticated;

DROP POLICY IF EXISTS "documents_read_registered" ON storage.objects;
CREATE POLICY "documents_read_registered" ON storage.objects FOR SELECT
TO authenticated
USING (
  bucket_id = 'documents'
  AND (
    EXISTS (
      SELECT 1 FROM public.documents d
      WHERE d.storage_path = objects.name AND d.status = 'available'
    )
    OR (
      owner_id = (auth.uid())::text
      AND public.can_manage_recipient_path(name)
      AND NOT public.document_path_registered(name)
    )
  )
);
