/*
# Document quarantine, content verification and malware-scan preparation

## Background
Uploaded documents were trusted based on the browser-declared file type.
Now every new document starts in quarantine and only becomes downloadable
after a server-side check of the actual file content (file signature /
"magic bytes") and, when configured, a malware scan.

## Modified table `documents` (new columns, all with safe defaults)
- `status` (text, default 'quarantined'): 'quarantined' | 'available' | 'rejected'
- `content_verified_at` (timestamptz): when the content check passed
- `malware_scan_status` (text, default 'pending'):
  'pending' | 'clean' | 'infected' | 'failed' | 'not_configured'
- `malware_scanned_at` (timestamptz)
- `rejection_reason` (text): short machine code, e.g. 'signature_mismatch'

## Storage access (tightened, not loosened)
- Policy `documents_read_registered` on `storage.objects` is replaced:
  a document file can only be read (or a link created) when its document
  row is visible to the caller under the existing rules AND has status
  'available'. Quarantined, rejected and unregistered files can no longer be
  read by anyone through the API (previously the uploader could read their
  own unregistered upload).

## New function (server-only)
- `document_set_verification(p_id, p_status, p_reason, p_scan)`: called only
  by the server-side verification function (service_role); moves a
  quarantined document to 'available' or 'rejected' and writes an audit entry.

## New feature flag
- `malware_scan_required` (off): when switched on, documents stay in
  quarantine until an external malware scanner reports them clean.

## Security
1. Users cannot change the new columns (no client UPDATE grant on documents).
2. The new function is executable by service_role only.
3. Existing access rules (who may see which document) are unchanged.
*/

ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'quarantined';
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS content_verified_at timestamptz;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS malware_scan_status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS malware_scanned_at timestamptz;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS rejection_reason text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'documents_status_check') THEN
    ALTER TABLE public.documents ADD CONSTRAINT documents_status_check CHECK (status IN ('quarantined','available','rejected'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'documents_malware_scan_status_check') THEN
    ALTER TABLE public.documents ADD CONSTRAINT documents_malware_scan_status_check CHECK (malware_scan_status IN ('pending','clean','infected','failed','not_configured'));
  END IF;
END $$;

DROP POLICY IF EXISTS "documents_read_registered" ON storage.objects;
CREATE POLICY "documents_read_registered" ON storage.objects FOR SELECT
TO authenticated
USING (
  bucket_id = 'documents'
  AND EXISTS (
    SELECT 1 FROM public.documents d
    WHERE d.storage_path = objects.name AND d.status = 'available'
  )
);

CREATE OR REPLACE FUNCTION public.document_set_verification(p_id uuid, p_status text, p_reason text, p_scan text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  d documents%ROWTYPE;
BEGIN
  IF p_status NOT IN ('available','rejected','quarantined') THEN RAISE EXCEPTION 'Invalid status'; END IF;
  IF p_scan NOT IN ('pending','clean','infected','failed','not_configured') THEN RAISE EXCEPTION 'Invalid scan status'; END IF;
  SELECT * INTO d FROM documents WHERE id = p_id FOR UPDATE;
  IF d.id IS NULL THEN RAISE EXCEPTION 'Not found'; END IF;
  IF d.status <> 'quarantined' THEN RETURN d.status; END IF;
  UPDATE documents SET
    status = p_status,
    content_verified_at = CASE WHEN p_status = 'available' OR (p_status = 'quarantined' AND p_reason IS NULL) THEN now() ELSE content_verified_at END,
    malware_scan_status = p_scan,
    malware_scanned_at = CASE WHEN p_scan IN ('clean','infected') THEN now() ELSE malware_scanned_at END,
    rejection_reason = CASE WHEN p_status = 'rejected' THEN left(coalesce(p_reason, 'rejected'), 60) ELSE NULL END
  WHERE id = p_id;
  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (d.uploaded_by, 'document.verification', 'document', p_id,
          jsonb_build_object('status', p_status, 'scan', p_scan, 'reason', p_reason));
  RETURN p_status;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.document_set_verification(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.document_set_verification(uuid, text, text, text) TO service_role;

INSERT INTO public.feature_flags (key, enabled, maturity, label, description)
VALUES ('malware_scan_required', false, 'beta', 'Virenprüfung erforderlich',
        'Dokumente bleiben in Quarantäne, bis ein externer Virenscanner sie als sauber meldet.')
ON CONFLICT (key) DO NOTHING;
