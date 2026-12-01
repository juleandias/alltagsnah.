'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, FileUp, Lock, Loader as Loader2, ShieldAlert, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { useAuth } from '@/components/auth-provider';
import { EmptyState, ErrorNotice, LoadingBlock } from '@/components/feedback';
import { formatDate } from '@/lib/format';
import { fetchRecipientRefs, type RecipientRef } from '@/lib/queries';
import { documentScanLabel, type MalwareScanStatus } from '@/lib/document-security';
import { supabase } from '@/lib/supabase';

const CATEGORIES: Record<string, string> = {
  care_contract: 'Pflege- oder Dienstleistungsvertrag',
  invoice: 'Rechnung',
  insurance: 'Pflegekasse / Versicherung',
  medical: 'Ärztliches Dokument',
  official: 'Amtliches Schreiben',
  other: 'Sonstiges',
};
const MIME = ['application/pdf', 'image/jpeg', 'image/png'];
const MAX_BYTES = 10 * 1024 * 1024;

type Doc = { id: string; recipient_id: string; category: string; title: string; storage_path: string; mime_type: string; size_bytes: number; retention_until: string | null; created_at: string; status: 'quarantined' | 'available' | 'rejected'; malware_scan_status: MalwareScanStatus };

const REJECTION_TEXT: Record<string, string> = {
  signature_mismatch: 'Der Dateiinhalt passt nicht zum Dateityp. Bitte laden Sie eine echte PDF-, JPG- oder PNG-Datei hoch.',
  malformed_file: 'Die Datei ist beschädigt oder unvollständig.',
  active_content: 'Die PDF-Datei enthält aktive Inhalte (z. B. Skripte) und wurde aus Sicherheitsgründen abgelehnt.',
  malware_detected: 'Die Datei wurde von der Virenprüfung abgelehnt.',
};

async function verifyDocument(id: string): Promise<{ status?: string; reason?: string; scan?: MalwareScanStatus }> {
  const { data, error } = await supabase.functions.invoke('document-verify', { body: { document_id: id } });
  if (error) {
    console.error('document verification failed', error);
    return {};
  }
  return (data ?? {}) as { status?: string; reason?: string; scan?: MalwareScanStatus };
}

function sizeLabel(bytes: number) {
  return bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function DocumentVault() {
  const { session } = useAuth();
  const uid = session?.user.id;
  const [recipients, setRecipients] = useState<RecipientRef[]>([]);
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [recipientId, setRecipientId] = useState('');
  const [category, setCategory] = useState('invoice');
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [toDelete, setToDelete] = useState<Doc | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!uid) return;
    try {
      const [refs, list] = await Promise.all([
        fetchRecipientRefs(uid),
        supabase.from('documents').select('id, recipient_id, category, title, storage_path, mime_type, size_bytes, retention_until, created_at, status, malware_scan_status').order('created_at', { ascending: false }).limit(200),
      ]);
      if (list.error) throw list.error;
      setRecipients(refs);
      setDocs((list.data ?? []) as Doc[]);
      setFailed(false);
      setRecipientId((cur) => cur || refs.find((r) => r.canManage)?.id || '');
    } catch (err) {
      console.error('documents vault load failed', err);
      setFailed(true);
    }
  }, [uid]);

  useEffect(() => {
    // Remote results update this screen after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const managed = recipients.filter((r) => r.canManage);
  const names = new Map(recipients.map((r) => [r.id, r.full_name]));

  const pickFile = (f: File | null) => {
    if (f && (!MIME.includes(f.type) || f.size > MAX_BYTES)) {
      toast.error('Bitte wählen Sie eine PDF-, JPG- oder PNG-Datei bis 10 MB.');
      if (fileInput.current) fileInput.current.value = '';
      setFile(null);
      return;
    }
    setFile(f);
    if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, '').slice(0, 160));
  };

  const upload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !recipientId || !title.trim()) return;
    setUploading(true);
    const safeName = file.name.toLowerCase().replace(/[^a-z0-9.]+/g, '-').slice(-80);
    const path = `${recipientId}/${crypto.randomUUID()}-${safeName}`;
    const up = await supabase.storage.from('documents').upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) {
      console.error('document upload failed', up.error);
      toast.error('Die Datei konnte nicht hochgeladen werden.');
      setUploading(false);
      return;
    }
    const { data: docId, error } = await supabase.rpc('register_document', { p_recipient: recipientId, p_path: path, p_title: title.trim(), p_category: category });
    if (error || typeof docId !== 'string') {
      console.error('document register failed', error);
      await supabase.storage.from('documents').remove([path]);
      toast.error('Das Dokument konnte nicht gespeichert werden.');
      setUploading(false);
      return;
    }
    const result = await verifyDocument(docId);
    if (result.status === 'available' && result.scan === 'clean') toast.success('Dateiinhalt und Virenprüfung waren erfolgreich.');
    else if (result.status === 'available' && result.scan === 'not_configured') toast.info('Dateiinhalt geprüft. Eine Virenprüfung war nicht konfiguriert und wurde nicht durchgeführt.');
    else if (result.status === 'available') toast.info('Dokument gespeichert. Der Status einer Virenprüfung ist nicht verfügbar.');
    else if (result.status === 'rejected') toast.error(REJECTION_TEXT[result.reason ?? ''] ?? 'Die Datei wurde bei der Sicherheitsprüfung abgelehnt.');
    else toast.info('Dokument gespeichert. Es wird noch geprüft und ist danach verfügbar.');
    setUploading(false);
    setTitle('');
    setFile(null);
    if (fileInput.current) fileInput.current.value = '';
    load();
  };

  const recheck = async (d: Doc) => {
    const result = await verifyDocument(d.id);
    if (result.status === 'available' && result.scan === 'clean') toast.success('Die Virenprüfung war erfolgreich.');
    else if (result.status === 'available' && result.scan === 'not_configured') toast.info('Dateiinhalt geprüft. Eine Virenprüfung wurde nicht durchgeführt.');
    else if (result.status === 'rejected') toast.error(REJECTION_TEXT[result.reason ?? ''] ?? 'Die Datei wurde abgelehnt.');
    else toast.info('Die Prüfung ist noch nicht abgeschlossen.');
    load();
  };

  const download = async (d: Doc) => {
    const ext = d.mime_type === 'application/pdf' ? 'pdf' : d.mime_type === 'image/png' ? 'png' : 'jpg';
    const fileName = `${d.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 80) || 'dokument'}.${ext}`;
    const { data, error } = await supabase.storage.from('documents').createSignedUrl(d.storage_path, 60, { download: fileName });
    if (error || !data?.signedUrl) {
      console.error('document download failed', error);
      toast.error('Das Dokument konnte nicht geöffnet werden.');
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };

  const remove = async () => {
    if (!toDelete) return;
    const d = toDelete;
    setToDelete(null);
    const { data, error } = await supabase.rpc('delete_document', { p_id: d.id });
    if (error) {
      console.error('document delete failed', error);
      toast.error(error.message.includes('Retention') ? 'Dieses Dokument muss wegen gesetzlicher Aufbewahrungsfristen noch gespeichert bleiben.' : 'Das Dokument konnte nicht gelöscht werden.');
      return;
    }
    if (typeof data === 'string') {
      const rm = await supabase.storage.from('documents').remove([data]);
      if (rm.error) console.error('document storage remove failed', rm.error);
    }
    toast.success('Dokument gelöscht.');
    load();
  };

  return (
    <section className="space-y-6">
      <div>
        <h2 className="font-display text-2xl">Eigene Dokumente</h2>
        <p className="mt-1 text-muted-foreground">Verträge, Rechnungen oder Schreiben der Pflegekasse sicher an einem Ort. Ärztliche Dokumente sehen nur Personen, die Hilfe organisieren dürfen.</p>
      </div>

      {managed.length > 0 && (
        <form onSubmit={upload} className="grid gap-4 rounded-2xl border bg-white p-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label className="font-bold">Für wen?</Label>
            <Select value={recipientId} onValueChange={setRecipientId}>
              <SelectTrigger><SelectValue placeholder="Person wählen" /></SelectTrigger>
              <SelectContent>{managed.map((r) => <SelectItem key={r.id} value={r.id}>{r.full_name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label className="font-bold">Art</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(CATEGORIES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="doc-title" className="font-bold">Bezeichnung</Label>
            <Input id="doc-title" required maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="z. B. Rechnung März" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="doc-file" className="font-bold">Datei (PDF, JPG, PNG – bis 10 MB)</Label>
            <Input id="doc-file" ref={fileInput} type="file" required accept="application/pdf,image/jpeg,image/png" onChange={(e) => pickFile(e.target.files?.[0] ?? null)} />
          </div>
          <div className="flex items-center justify-between gap-4 sm:col-span-2">
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Lock className="h-4 w-4" /> Privat gespeichert. Eine Virenprüfung wird nur als erfolgreich angezeigt, wenn sie tatsächlich abgeschlossen wurde. Links gelten nur 60 Sekunden.</p>
            <Button type="submit" disabled={uploading || !file || !recipientId}>
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />} Hochladen
            </Button>
          </div>
        </form>
      )}

      {failed ? (
        <ErrorNotice text="Die Dokumente konnten nicht geladen werden." onRetry={load} />
      ) : docs === null ? (
        <LoadingBlock rows={2} />
      ) : docs.length === 0 ? (
        <EmptyState
          icon={FileUp}
          title="Noch keine eigenen Dokumente"
          text={managed.length > 0 ? 'Laden Sie oben z. B. einen Vertrag oder eine Rechnung hoch.' : 'Sobald Sie eine Person anlegen oder verwalten dürfen, können Sie hier Dokumente ablegen.'}
        />
      ) : (
        <ul className="divide-y rounded-2xl border bg-white">
          {docs.map((d) => {
            const canManage = recipients.find((r) => r.id === d.recipient_id)?.canManage;
            return (
              <li key={d.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{d.title}</p>
                  <p className="text-sm text-muted-foreground">
                    {CATEGORIES[d.category] ?? d.category} · {names.get(d.recipient_id) ?? 'Angehörige/r'} · {formatDate(d.created_at, 'd. MMM yyyy')} · {sizeLabel(d.size_bytes)}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-muted-foreground">
                    {documentScanLabel(d.status, d.malware_scan_status)}
                  </p>
                </div>
                <div className="flex gap-2">
                  {d.status === 'available' ? (
                    <Button variant="outline" size="sm" onClick={() => download(d)}><Download className="h-4 w-4" /> Herunterladen</Button>
                  ) : d.status === 'quarantined' ? (
                    <Button variant="outline" size="sm" onClick={() => recheck(d)}><ShieldAlert className="h-4 w-4" /> Wird geprüft</Button>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-3 py-1 text-sm font-bold text-red-700"><ShieldAlert className="h-4 w-4" /> Abgelehnt</span>
                  )}
                  {canManage && <Button variant="ghost" size="sm" aria-label="Löschen" onClick={() => setToDelete(d)}><Trash2 className="h-4 w-4" /></Button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Dokument löschen?</AlertDialogTitle>
            <AlertDialogDescription>„{toDelete?.title}“ wird endgültig entfernt – für alle, die Zugriff haben.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Abbrechen</AlertDialogCancel>
            <AlertDialogAction onClick={remove}>Löschen</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
