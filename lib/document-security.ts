export type ScannedDocumentStatus = 'quarantined' | 'available' | 'rejected';
export type MalwareScanStatus = 'pending' | 'clean' | 'infected' | 'failed' | 'not_configured';

export function documentScanLabel(status: ScannedDocumentStatus, scan: MalwareScanStatus) {
  if (status === 'rejected' && scan === 'infected') return 'Virenprüfung hat Schadsoftware erkannt';
  if (status === 'available' && scan === 'clean') return 'Virenprüfung erfolgreich';
  if (scan === 'not_configured') return 'Keine Virenprüfung durchgeführt';
  if (scan === 'failed') return 'Virenprüfung fehlgeschlagen';
  if (status === 'quarantined') return 'Noch nicht freigegeben';
  if (status === 'rejected') return 'Datei abgelehnt';
  return 'Virenprüfung ausstehend';
}
